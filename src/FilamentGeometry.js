// ============================================================================
// FilamentGeometry — the static vertex/index buffers the filament pass draws.
//
// Because every node's position is computed analytically in the vertex shader,
// the buffers only need to carry identity: which filament a vertex belongs to,
// how far along that filament it sits, and which side of the ribbon it forms.
// They are uploaded once and never touched again — no per-frame CPU work and
// no bandwidth spent streaming positions.
//
// Layout, per filament:
//   nodes N  ->  2N vertices (one pair per node)
//              ->  (N-1) quads -> (N-1)*6 indices
// Adjacent quads share the node pair between them, which keeps each ribbon
// continuous along its whole length.
//
// Filament count adapts at runtime by drawing a *prefix* of the index buffer.
// Since a filament's character is derived from a hash of its id, any prefix is
// still a representative mix of all four archetypes.
// ============================================================================

export class FilamentGeometry {
  constructor(gl, caps, filamentCount, nodesPerFilament) {
    this.gl = gl;
    this.filamentCount = filamentCount;
    this.nodes = nodesPerFilament;
    this.segments = nodesPerFilament - 1;
    this.indicesPerFilament = this.segments * 6;
    this.chunks = [];

    const useUint = caps.uintIndices;
    this.indexType = useUint ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;

    // With only 16-bit indices available the vertex space per draw is capped
    // at 65536, so the population is split into several buffers.
    const maxVertsPerChunk = useUint ? 4194304 : 65536;
    const filamentsPerChunk = Math.max(1, Math.floor(maxVertsPerChunk / (this.nodes * 2)));

    for (let start = 0; start < filamentCount; start += filamentsPerChunk) {
      const count = Math.min(filamentsPerChunk, filamentCount - start);
      this.chunks.push(this._buildChunk(start, count, useUint));
    }
  }

  _buildChunk(firstFilament, count, useUint) {
    const gl = this.gl;
    const nodes = this.nodes;
    const vertexCount = count * nodes * 2;
    const indexCount = count * this.segments * 6;

    // Interleaved: [filamentId, arcPosition, side]
    const vertices = new Float32Array(vertexCount * 3);
    const indices = useUint ? new Uint32Array(indexCount) : new Uint16Array(indexCount);

    let v = 0;
    let i = 0;
    const invSeg = 1 / this.segments;

    for (let fLocal = 0; fLocal < count; fLocal++) {
      const fid = firstFilament + fLocal;
      const baseVertex = fLocal * nodes * 2;

      for (let n = 0; n < nodes; n++) {
        const s = n * invSeg;
        vertices[v++] = fid; vertices[v++] = s; vertices[v++] = -1;
        vertices[v++] = fid; vertices[v++] = s; vertices[v++] = 1;
      }

      for (let n = 0; n < this.segments; n++) {
        const a = baseVertex + n * 2;       // node n, side -1
        const b = a + 1;                    // node n, side +1
        const c = a + 2;                    // node n+1, side -1
        const d = a + 3;                    // node n+1, side +1
        indices[i++] = a; indices[i++] = b; indices[i++] = c;
        indices[i++] = b; indices[i++] = d; indices[i++] = c;
      }
    }

    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

    return { vbo, ibo, firstFilament, filamentCount: count, indexCount };
  }

  // Binds and draws the first `activeFilaments` filaments across all chunks.
  draw(attribs, activeFilaments) {
    const gl = this.gl;
    const stride = 12; // 3 floats
    let remaining = Math.max(0, Math.min(activeFilaments, this.filamentCount));

    for (let c = 0; c < this.chunks.length && remaining > 0; c++) {
      const chunk = this.chunks[c];
      const draw = Math.min(remaining, chunk.filamentCount);

      gl.bindBuffer(gl.ARRAY_BUFFER, chunk.vbo);
      gl.enableVertexAttribArray(attribs.a_fid);
      gl.vertexAttribPointer(attribs.a_fid, 1, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(attribs.a_s);
      gl.vertexAttribPointer(attribs.a_s, 1, gl.FLOAT, false, stride, 4);
      gl.enableVertexAttribArray(attribs.a_side);
      gl.vertexAttribPointer(attribs.a_side, 1, gl.FLOAT, false, stride, 8);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, chunk.ibo);
      gl.drawElements(gl.TRIANGLES, draw * this.indicesPerFilament, this.indexType, 0);

      remaining -= draw;
    }
  }

  get triangleCount() {
    return this.filamentCount * this.segments * 2;
  }

  dispose() {
    const gl = this.gl;
    for (const chunk of this.chunks) {
      gl.deleteBuffer(chunk.vbo);
      gl.deleteBuffer(chunk.ibo);
    }
    this.chunks.length = 0;
  }
}
