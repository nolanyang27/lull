/* Layers of the seabed network, compiled to WebAssembly for the page.
 * Arrays are channel-first. Images are padded by repeating the edge. */
#define EXPORT(n) __attribute__((export_name(#n)))
#define R restrict
extern unsigned char __heap_base;

EXPORT(base) unsigned base(void) { return ((unsigned)&__heap_base + 63) & ~63u; }

/* out = in + bias, pointwise mix of channels */
EXPORT(conv1) void conv1(const float *R x, float *R y, const float *R w, const float *R b, int ci, int co, int n) {
  for (int o = 0; o < co; o++) {
    float *R q = y + o * n;
    for (int k = 0; k < n; k++) q[k] = b[o];
    for (int i = 0; i < ci; i++) {
      const float *R p = x + i * n; float a = w[o * ci + i];
      for (int k = 0; k < n; k++) q[k] += a * p[k];
    }
  }
}

/* 3 by 3 convolution of relu(x); pad holds (h + 2) * (w + 2) * c floats */
EXPORT(conv3) void conv3(const float *R x, float *R y, const float *R w, const float *R b, float *R pad, int c, int h, int wd) {
  int s = wd + 2, ps = s * (h + 2);
  for (int i = 0; i < c; i++)
    for (int r = -1; r <= h; r++) {
      int rr = r < 0 ? 0 : r >= h ? h - 1 : r;
      const float *R p = x + (i * h + rr) * wd; float *R q = pad + i * ps + (r + 1) * s + 1;
      for (int k = 0; k < wd; k++) q[k] = p[k] > 0 ? p[k] : 0;
      q[-1] = q[0]; q[wd] = q[wd - 1];
    }
  for (int o = 0; o < c; o++) {
    float *R q = y + o * h * wd;
    for (int k = 0; k < h * wd; k++) q[k] = b[o];
    for (int i = 0; i < c; i++) {
      const float *R f = w + (o * c + i) * 9;
      for (int r = 0; r < h; r++) {
        const float *R p0 = pad + i * ps + r * s, *R p1 = p0 + s, *R p2 = p1 + s; float *R t = q + r * wd;
        for (int k = 0; k < wd; k++)
          t[k] += f[0] * p0[k] + f[1] * p0[k + 1] + f[2] * p0[k + 2] +
                  f[3] * p1[k] + f[4] * p1[k + 1] + f[5] * p1[k + 2] +
                  f[6] * p2[k] + f[7] * p2[k + 1] + f[8] * p2[k + 2];
      }
    }
  }
}
EXPORT(add) void add(float *R x, const float *R y, int n) { for (int k = 0; k < n; k++) x[k] += y[k]; }
EXPORT(relu) void relu(float *R x, int n) { for (int k = 0; k < n; k++) x[k] = x[k] > 0 ? x[k] : 0; }
EXPORT(halve) void halve(const float *R x, float *R y, int c, int h, int w) {
  for (int i = 0; i < c; i++) for (int r = 0; r < h / 2; r++) {
    const float *R a = x + (i * h + 2 * r) * w, *R b = a + w; float *R q = y + (i * (h / 2) + r) * (w / 2);
    for (int k = 0; k < w / 2; k++) q[k] = .25f * (a[2 * k] + a[2 * k + 1] + b[2 * k] + b[2 * k + 1]);
  }
}
EXPORT(twice) void twice(const float *R x, float *R y, int c, int h, int w) {
  for (int i = 0; i < c; i++) for (int r = 0; r < 2 * h; r++) for (int k = 0; k < 2 * w; k++)
    y[(i * 2 * h + r) * 2 * w + k] = x[(i * h + r / 2) * w + k / 2];
}
