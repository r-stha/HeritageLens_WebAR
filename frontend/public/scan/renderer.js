// Each Gaussian occupies two RGBA32UI texels. Its nine directional colour
// coefficients are retained so glancing views can differ from frontal ones.
const vertex = `#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D data;
uniform vec3 eye, right, up, forward;
uniform vec2 viewport;
uniform float focal;
layout(location=0) in uint id;
out vec2 delta;
flat out vec4 color;

vec4 bytes4(uint v) {
  return vec4(uvec4(v, v>>8u, v>>16u, v>>24u) & 255u);
}
vec4 signed4(uint v) {
  vec4 values = bytes4(v);
  return (values - 256.*step(vec4(128.),values))/127.;
}

mat3 quaternion(vec4 q) {
  float w=q.x,x=q.y,y=q.z,z=q.w;
  return mat3(
    1.-2.*(y*y+z*z),2.*(x*y+w*z),2.*(x*z-w*y),
    2.*(x*y-w*z),1.-2.*(x*x+z*z),2.*(y*z+w*x),
    2.*(x*z+w*y),2.*(y*z-w*x),1.-2.*(x*x+y*y)
  );
}

void main() {
  ivec2 uv = ivec2(int(id & 1023u)*2, int(id >> 10));
  uvec4 a = texelFetch(data, uv, 0);
  vec3 offset = uintBitsToFloat(a.xyz) - eye;
  float depth = dot(forward,offset);
  vec2 direction = vec2(dot(right,offset),dot(up,offset))/depth;
  vec2 center = direction * focal;
  if (depth < .12 || any(greaterThan(abs(center),viewport*.72))) {
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  uvec4 b = texelFetch(data, uv+ivec2(1,0), 0);
  mat3 worldToLocal = transpose(quaternion(normalize(signed4(b.x))));
  vec3 radius = exp2(bytes4(b.y).xyz / 16.-12.);
  // Project the rotated 3D covariance using the perspective Jacobian.
  vec3 dx = worldToLocal * (right - forward * direction.x) * radius * (focal/depth);
  vec3 dy = worldToLocal * (up - forward * direction.y) * radius * (focal/depth);
  float xx=dot(dx,dx)+.3, xy=dot(dx,dy), yy=dot(dy,dy)+.3;
  // Cholesky factor of the 2x2 screen covariance maps the unit circle to the ellipse.
  float x=sqrt(xx), y=xy/x;
  mat2 shape = mat2(x,y,0.,sqrt(max(.01,yy-y*y)));
  delta=vec2((gl_VertexID & 1)==0 ? -3.:3., (gl_VertexID & 2)==0 ? -3.:3.);
  gl_Position=vec4(2.*(center + shape*delta)/viewport,0.,1.);
  vec4 c0=signed4(b.y), c1=signed4(b.z), c2=signed4(b.w);
  vec3 view=normalize(offset);
  color=bytes4(a.w)/255.;
  color.rgb+=.48860251 * (-view.y*vec3(c0.w,c1.xy)+view.z*vec3(c1.zw,c2.x)-view.x*c2.yzw);
  color.rgb=clamp(color.rgb,0.,1.);
}`

const fragment = `#version 300 es
precision highp float;
in vec2 delta;
flat in vec4 color;
out vec4 pixel;
void main() {
  float alpha = min(.995, color.a * exp(-.5*dot(delta,delta)));
  if(alpha < .0039) discard;
  pixel=vec4(color.rgb * alpha, alpha);
}`

function shader(gl, type, code) {
  const stage = gl.createShader(type)
  gl.shaderSource(stage, code)
  gl.compileShader(stage)
  if (!gl.getShaderParameter(stage, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(stage))
  return stage
}

export function createRenderer(canvas, bytes) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false })
  if (!gl) throw Error('WebGL 2 is required to view the photo scan.')
  const count = bytes.byteLength / 32
  if (!Number.isInteger(count) || !count || count > 1024 * gl.getParameter(gl.MAX_TEXTURE_SIZE))
    throw Error('The photo scan file could not be read.')
  const program = gl.createProgram()
  gl.attachShader(program, shader(gl, gl.VERTEX_SHADER, vertex))
  gl.attachShader(program, shader(gl, gl.FRAGMENT_SHADER, fragment))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  const loc = (name) => gl.getUniformLocation(program, name)
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  const rows = Math.ceil(count / 1024)
  const packed = new Uint32Array(rows * 2048 * 4)
  packed.set(new Uint32Array(bytes))
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, 2048, rows, 0, gl.RGBA_INTEGER, gl.UNSIGNED_INT, packed)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.enableVertexAttribArray(0)
  gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 0, 0)
  gl.vertexAttribDivisor(0, 1)

  // Nearby splats are stored together. Bound each group once so close-ups
  // can skip whole sections of the temple before sorting and uploading IDs.
  const xyz = new Float32Array(bytes)
  const groups = []
  for (let first = 0; first < count; first += 512) {
    const end = Math.min(count, first + 512)
    const lo = [Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity]
    for (let i = first; i < end; i++) {
      for (let k = 0; k < 3; k++) {
        const value = xyz[8 * i + k]
        lo[k] = Math.min(lo[k], value)
        hi[k] = Math.max(hi[k], value)
      }
    }
    const center = lo.map((value, k) => (value + hi[k]) / 2)
    const radius = Math.hypot(...center.map((value, k) => value - lo[k])) + 0.001
    groups.push({ first, end, center, radius })
  }
  const depth = new Uint16Array(count)
  const buckets = new Uint32Array(65536)
  const order = new Uint32Array(count)
  function sort([x, y, z], s, c, t, b, distance, height, halfX, halfY) {
    buckets.fill(0)
    const visible = []
    for (const group of groups) {
      const { first, end, center, radius } = group
      const along = distance - s * center[0] - c * center[2]
      const rise = center[1] - height
      const far = along * b + rise * t + radius
      if (far < 0.12) continue
      if (Math.abs(c * center[0] - s * center[2]) > far * halfX + radius) continue
      if (Math.abs(b * rise - t * along) > far * halfY + radius) continue
      visible.push(group)
      for (let i = first, j = 8 * first; i < end; i++, j += 8) {
        const d = xyz[j] * x + xyz[j + 1] * y + xyz[j + 2] * z
        const bin = Math.max(0, Math.min(65535, (32768 - d * 1600) | 0))
        buckets[bin]++
        depth[i] = bin
      }
    }
    let start = 0
    for (let i = 0; i < buckets.length; i++) {
      const n = buckets[i]
      buckets[i] = start
      start += n
    }
    for (const { first, end } of visible) {
      for (let i = first; i < end; i++) order[buckets[depth[i]]++] = i
    }
    gl.bufferData(gl.ARRAY_BUFFER, order.subarray(0, start), gl.DYNAMIC_DRAW)
    return start
  }

  return function draw({ yaw, pitch, distance, height, fov }) {
    const ratio = Math.min(
      window.devicePixelRatio,
      2,
      2000 / Math.max(canvas.clientWidth, canvas.clientHeight),
    )
    const w = Math.round(canvas.clientWidth * ratio),
      h = Math.round(canvas.clientHeight * ratio)
    if (!w || !h) return
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const s = Math.sin(yaw),
      c = Math.cos(yaw),
      t = Math.sin(pitch),
      b = Math.cos(pitch)
    const forward = [-s * b, t, -c * b]
    const focal = (h * 0.5) / Math.tan(fov * 0.5)
    // Match the padded limits of the vertex shader.
    const instances = sort(forward, s, c, t, b, distance, height, 0.72 * w / focal, 0.72 * h / focal)
    gl.viewport(0, 0, w, h)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform2f(loc('viewport'), w, h)
    gl.uniform1f(loc('focal'), focal)
    gl.uniform3f(loc('eye'), s * distance, height, c * distance)
    gl.uniform3f(loc('right'), c, 0, -s)
    gl.uniform3f(loc('up'), s * t, b, c * t)
    gl.uniform3fv(loc('forward'), forward)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, instances)
  }
}
