// ============================================================================
// glutil — thin WebGL plumbing shared by every pass of the filament engine.
//
// The renderer is written once against GLSL ES 1.00 so that a single set of
// shader sources runs unmodified on both WebGL2 and WebGL1. This module hides
// the remaining differences between the two (float render-target formats,
// 32-bit index support) behind a capability object.
// ============================================================================

const CONTEXT_ATTRS = {
  alpha: false,
  antialias: false,
  depth: false,
  stencil: false,
  premultipliedAlpha: false,
  preserveDrawingBuffer: false,
  powerPreference: 'high-performance',
  desynchronized: true,
  failIfMajorPerformanceCaveat: false
};

const HALF_FLOAT_OES = 0x8d61;

// Creates the best available context, or returns null so the caller can fall
// back to the legacy canvas-2D heart.
export function createGL(canvas) {
  let gl = null;
  let isWebGL2 = false;

  try {
    gl = canvas.getContext('webgl2', CONTEXT_ATTRS);
    isWebGL2 = !!gl;
  } catch (e) { /* fall through */ }

  if (!gl) {
    try {
      gl = canvas.getContext('webgl', CONTEXT_ATTRS) ||
           canvas.getContext('experimental-webgl', CONTEXT_ATTRS);
    } catch (e) { /* fall through */ }
  }

  if (!gl) return null;

  return { gl, isWebGL2, caps: detectCaps(gl, isWebGL2) };
}

// Probes for the extensions the engine cares about. Every float-target result
// is verified with a real framebuffer-completeness check, because a handful of
// drivers advertise the extension and then refuse to render to the format.
function detectCaps(gl, isWebGL2) {
  const caps = {
    uintIndices: isWebGL2 || !!gl.getExtension('OES_element_index_uint'),
    halfFloat: false,
    linearFloat: false,
    internalFormat: gl.RGBA,
    format: gl.RGBA,
    type: gl.UNSIGNED_BYTE,
    // With an 8-bit fallback target, accumulated energy has to be scaled down
    // to survive clamping to [0,1]; the composite pass scales it back up.
    energyScale: 1.0,
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048
  };

  let type = null;
  let internalFormat = gl.RGBA;

  if (isWebGL2) {
    if (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')) {
      type = gl.HALF_FLOAT;
      internalFormat = gl.RGBA16F;
    }
    // RGBA16F is filterable in core WebGL2.
    caps.linearFloat = true;
  } else {
    const halfExt = gl.getExtension('OES_texture_half_float');
    if (halfExt && gl.getExtension('EXT_color_buffer_half_float')) {
      type = halfExt.HALF_FLOAT_OES || HALF_FLOAT_OES;
      internalFormat = gl.RGBA;
    }
    caps.linearFloat = !!gl.getExtension('OES_texture_half_float_linear');
  }

  if (type !== null && probeRenderTarget(gl, internalFormat, gl.RGBA, type)) {
    caps.halfFloat = true;
    caps.internalFormat = internalFormat;
    caps.type = type;
  } else {
    caps.halfFloat = false;
    caps.linearFloat = true; // RGBA8 is always filterable
    caps.internalFormat = gl.RGBA;
    caps.type = gl.UNSIGNED_BYTE;
    caps.energyScale = 0.14; // ~1/7 of the HDR range packed into 8 bits
  }

  return caps;
}

function probeRenderTarget(gl, internalFormat, format, type) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.deleteFramebuffer(fb);
  gl.deleteTexture(tex);
  return ok;
}

// ---------------------------------------------------------------------------
// Programs
// ---------------------------------------------------------------------------

export function createProgram(gl, vertexSource, fragmentSource, name) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSource, name + ':vertex');
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource, name + ':fragment');
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`[crimson-heart] link failed for "${name}": ${log}`);
  }

  // Shader objects are reference-counted by the program; detaching lets the
  // driver reclaim the compiled sources immediately.
  gl.detachShader(program, vs);
  gl.detachShader(program, fs);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  return { program, uniforms: reflectUniforms(gl, program), attribs: reflectAttribs(gl, program) };
}

function compileShader(gl, type, source, label) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    const numbered = source.split('\n').map((l, i) => `${String(i + 1).padStart(4)} | ${l}`).join('\n');
    gl.deleteShader(shader);
    throw new Error(`[crimson-heart] compile failed for "${label}": ${log}\n${numbered}`);
  }
  return shader;
}

function reflectUniforms(gl, program) {
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    if (!info) continue;
    const name = info.name.replace(/\[0\]$/, '');
    uniforms[name] = gl.getUniformLocation(program, name);
  }
  return uniforms;
}

function reflectAttribs(gl, program) {
  const attribs = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveAttrib(program, i);
    if (!info) continue;
    attribs[info.name] = gl.getAttribLocation(program, info.name);
  }
  return attribs;
}

// ---------------------------------------------------------------------------
// Render targets
// ---------------------------------------------------------------------------

export function createRenderTarget(gl, caps, width, height, linear) {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const useLinear = linear && caps.linearFloat;
  const filter = useLinear ? gl.LINEAR : gl.NEAREST;

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, caps.internalFormat, w, h, 0, caps.format, caps.type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);

  return { texture, framebuffer, width: w, height: h };
}

export function deleteRenderTarget(gl, rt) {
  if (!rt) return;
  gl.deleteFramebuffer(rt.framebuffer);
  gl.deleteTexture(rt.texture);
}

export function bindRenderTarget(gl, rt) {
  if (rt) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.framebuffer);
    gl.viewport(0, 0, rt.width, rt.height);
  } else {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}

// ---------------------------------------------------------------------------
// Fullscreen quad used by every post pass
// ---------------------------------------------------------------------------

export function createFullscreenQuad(gl) {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -1, -1, 3, -1, -1, 3
  ]), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  return buffer;
}

export function drawFullscreenQuad(gl, quadBuffer, attribLocation) {
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.enableVertexAttribArray(attribLocation);
  gl.vertexAttribPointer(attribLocation, 2, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// ---------------------------------------------------------------------------
// Small matrix helper — the engine only ever needs a 3x3 rotation, so this
// avoids pulling in a matrix library for two multiplies per frame.
// ---------------------------------------------------------------------------

// Column-major 3x3 for yaw (around Y) then pitch (around X), matching the
// column-major layout uniformMatrix3fv expects.
export function yawPitchMatrix(yaw, pitch, out) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const m = out || new Float32Array(9);

  // R = Rx(pitch) * Ry(yaw)
  m[0] = cy;        m[1] = sp * sy;   m[2] = -cp * sy;
  m[3] = 0;         m[4] = cp;        m[5] = sp;
  m[6] = sy;        m[7] = -sp * cy;  m[8] = cp * cy;
  return m;
}
