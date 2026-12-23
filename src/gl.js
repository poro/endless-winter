// Thin WebGL2 helpers. No engine, just less typing.
export function program(gl, vs, fs, name = '') {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost())
      throw new Error(`Shader ${name}: ` + gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
    throw new Error(`Link ${name}: ` + gl.getProgramInfoLog(p));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
  let unit = 0;
  for (let i = 0; i < n; i++) {
    const a = gl.getActiveUniform(p, i), e = { loc: gl.getUniformLocation(p, a.name), type: a.type };
    if ([gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_2D_SHADOW].includes(a.type)) e.unit = unit++;
    u[a.name.replace('[0]', '')] = e;
  }
  return { p, u };
}

/** Set uniforms by name on the bound program; unknown names are ignored. */
export function set(gl, prog, values) {
  for (const k in values) {
    const u = prog.u[k], v = values[k];
    if (!u) continue;
    switch (u.type) {
      case gl.FLOAT: typeof v === 'number' ? gl.uniform1f(u.loc, v) : gl.uniform1fv(u.loc, v); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
      case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
      default:
        gl.activeTexture(gl.TEXTURE0 + u.unit);
        gl.bindTexture(u.type === gl.SAMPLER_3D ? gl.TEXTURE_3D : gl.TEXTURE_2D, v);
        gl.uniform1i(u.loc, u.unit);
    }
  }
}
export function use(gl, prog, ...sets) {
  gl.useProgram(prog.p);
  for (const s of sets) set(gl, prog, s);
}

/** attrs: [[components, data | byteLength], ...]; one buffer per attribute. */
export function mesh(gl, attrs, index, dynamic = false) {
  const vao = gl.createVertexArray(), usage = dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW;
  gl.bindVertexArray(vao);
  const buffers = attrs.map(([size, data], i) => {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, 0, 0);
    return b;
  });
  let ibo = null;
  if (index) {
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, (ibo = gl.createBuffer()));
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, usage);
  }
  gl.bindVertexArray(null);
  return { vao, buffers, ibo, count: index ? index.length ?? 0 : 0 };
}

export function upload(gl, buffer, data, length = data.length) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  if (length) gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, length);
}

export function texture(gl, w, h, { format = gl.RGBA8, filter = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE, wrapT = wrap, mips = false } = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, format, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
  return t;
}

export function target(gl, tex, w, h, attachment = gl.COLOR_ATTACHMENT0) {
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, attachment, gl.TEXTURE_2D, tex, 0);
  return { fbo, tex, w, h };
}

/** Triangle indices for a rows x cols grid of vertices. */
export function gridIndex(rows, cols) {
  const idx = new Uint32Array((rows - 1) * (cols - 1) * 6);
  let k = 0;
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + cols;
      idx[k++] = a; idx[k++] = b; idx[k++] = a + 1;
      idx[k++] = a + 1; idx[k++] = b; idx[k++] = b + 1;
    }
  return idx;
}
