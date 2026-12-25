/* A phase-resolving wave model for beaches.
 *
 * Extended Boussinesq equations of Madsen and Sorensen (1992), B = 1/15, in
 * conserved variables: surface elevation e, and volume fluxes p (onshore) and
 * q (along the beach). Fluxes use fifth-order WENO reconstruction and an HLL
 * solver; the wet/dry front uses the hydrostatic reconstruction of Audusse et
 * al. (2004). Breaking adds the eddy viscosity of Kennedy et al. (2000).
 *
 * Row i runs from offshore to the beach, column j along it (periodic).
 * The same file is compiled to native code for the training set and to
 * WebAssembly for the page, so both run identical physics.
 */
#include <stddef.h>

#ifndef MAXN
#define MAXN 256
#endif
#ifndef MAXM
#define MAXM 256
#endif
#define G 3
#define NR (MAXN + 2 * G)
#define S (MAXM + 2 * G)
#define SIZE (NR * S)
#define MAXW 64
#define ZONE 24
#define g 9.81f
#define BB (1.0f / 15.0f)
#define HMIN 0.01f
#define HSH 0.15f
#ifdef __wasm__
#define EXPORT(n) __attribute__((export_name(#n)))
#define TLS
/* no C library here, so supply the two calls the compiler may emit */
void *memset(void *d, int v, size_t n) { char *p = d; while (n--) { *p++ = v; __asm__(""); } return d; }
void *memcpy(void *d, const void *s, size_t n) { char *p = d; const char *q = s; while (n--) { *p++ = *q++; __asm__(""); } return d; }
#else
#define EXPORT(n)
#define TLS _Thread_local
#endif
#define FLD static TLS float __attribute__((aligned(64)))
#define AT(i, j) (((i) + G) * S + (j) + G)

FLD d[SIZE], e[SIZE], p[SIZE], q[SIZE], us[SIZE], vs[SIZE];
FLD e0[SIZE], us0[SIZE], vs0[SIZE];
FLD u[SIZE], v[SIZE], h[SIZE], re[SIZE], ru[SIZE], rv[SIZE];
FLD fe[SIZE], fu[SIZE], fv[SIZE], eL[SIZE], eR[SIZE], hL[SIZE], hR[SIZE];
FLD nu[SIZE], age[SIZE], foam[SIZE], fnew[SIZE], um[SIZE], vm[SIZE], em[SIZE], bm[SIZE], et[SIZE];
FLD disp[SIZE], exx[SIZE], eyy[SIZE], exy[SIZE];
FLD ax[SIZE], bx[SIZE], cx[SIZE], ay[SIZE], by[SIZE], cy[SIZE], cyw[SIZE], cyz[SIZE];
FLD ox[SIZE], oy[SIZE], sx[SIZE], sy[SIZE];
static TLS int flat[MAXN];
FLD dx_d[SIZE], dy_d[SIZE], tmp[SIZE];
FLD wa[MAXW], wkx[MAXW], wky[MAXW], ww[MAXW], wph[MAXW], wcp[MAXW], wcq[MAXW];
FLD wcx[MAXW], wsx[MAXW], wcy[MAXW], wsy[MAXW];
static TLS int N, M, NW;
static TLS float dx, dt, cd, meanTau;
static TLS double now, since;

static inline float fmin2(float a, float b) { return a < b ? a : b; }
static inline float fmax2(float a, float b) { return a > b ? a : b; }
#define sqrtf __builtin_sqrtf
#define fabsf __builtin_fabsf

/* sine and cosine good to 1e-6, so the file needs no maths library */
static void sincos_(double a, float *s, float *c) {
  double k = a * 0.6366197723675814;
  long long n = (long long)(k + (k >= 0 ? 0.5 : -0.5));
  double r = a - n * 1.5707963267948966, r2 = r * r;
  double sn = r * (1 + r2 * (-1 / 6. + r2 * (1 / 120. + r2 * (-1 / 5040. + r2 / 362880.))));
  double cs = 1 + r2 * (-0.5 + r2 * (1 / 24. + r2 * (-1 / 720. + r2 * (1 / 40320. - r2 / 3628800.))));
  switch (n & 3) {
    case 0: *s = sn; *c = cs; break;
    case 1: *s = cs; *c = -sn; break;
    case 2: *s = -sn; *c = -cs; break;
    default: *s = -cs; *c = sn;
  }
}

static void wrap(float *a) {
  for (int i = 0; i < N; i++) {
    float *r = a + AT(i, 0);
    for (int k = 1; k <= G; k++) { r[-k] = r[M - k]; r[M + k - 1] = r[k - 1]; }
  }
  for (int k = 1; k <= G; k++)
    for (int j = -G; j < M + G; j++) {
      a[AT(-k, j)] = a[AT(0, j)];
      a[AT(N - 1 + k, j)] = a[AT(N - 1, j)];
    }
}

EXPORT(depth) float *surf_depth(void) { return d; }
EXPORT(eta) float *surf_eta(void) { return e; }
EXPORT(fluxx) float *surf_p(void) { return p; }
EXPORT(fluxy) float *surf_q(void) { return q; }
EXPORT(setclock) void surf_setclock(double t) { now = t; since = t - meanTau; }
EXPORT(velx) float *surf_u(void) { return u; }
EXPORT(vely) float *surf_v(void) { return v; }
EXPORT(foam) float *surf_foam(void) { return foam; }
EXPORT(breaking) float *surf_breaking(void) { return bm; }
EXPORT(meanu) float *surf_um(void) { return um; }
EXPORT(meanv) float *surf_vm(void) { return vm; }
EXPORT(meaneta) float *surf_em(void) { return em; }
EXPORT(waves) float *surf_waves(void) { return wa; }
EXPORT(wavekx) float *surf_wkx(void) { return wkx; }
EXPORT(waveky) float *surf_wky(void) { return wky; }
EXPORT(wavew) float *surf_ww(void) { return ww; }
EXPORT(wavephase) float *surf_wph(void) { return wph; }
EXPORT(stride) int surf_stride(void) { return S; }
EXPORT(origin) int surf_origin(void) { return AT(0, 0); }
EXPORT(clock) double surf_clock(void) { return now; }
EXPORT(timestep) float surf_dt(void) { return dt; }

/* Call after writing the depths. Rebuilds the implicit dispersion operators. */
EXPORT(bed) void surf_bed(void) {
  wrap(d);
  float r = 1 / (2 * dx), r2 = 1 / (dx * dx);
  for (int i = 0; i < N; i++) {
    flat[i] = 1;
    for (int j = 0; j < M; j++) {
      int c = AT(i, j);
      float s = fmin2(fmax2((d[c] - 0.25f) / 0.5f, 0), 1);
      disp[c] = s * s * (3 - 2 * s);
      dx_d[c] = (d[c + S] - d[c - S]) * r;
      dy_d[c] = (d[c + 1] - d[c - 1]) * r;
      float dc = fmax2(d[c], 0), a2 = disp[c] * (BB + 1 / 3.f) * dc * dc * r2;
      float ex = disp[c] * dc * dx_d[c] / 3 * r, ey = disp[c] * dc * dy_d[c] / 3 * r;
      ox[c] = oy[c] = -a2; sx[c] = -ex; sy[c] = -ey;
      if (disp[c] > 0) flat[i] = 0;
      ax[c] = i ? -a2 + ex : 0; bx[c] = 1 + 2 * a2; cx[c] = i < N - 1 ? -a2 - ex : 0;
      ay[c] = -a2 + ey; by[c] = 1 + 2 * a2; cy[c] = -a2 - ey;
    }
  }
  /* factor once: x sweeps by row, y sweeps with the periodic correction */
  for (int j = 0; j < M; j++)
    for (int i = 0; i < N; i++) {
      int c = AT(i, j);
      float m = bx[c] - (i ? ax[c] * cx[c - S] : 0);
      bx[c] = 1 / m; cx[c] *= bx[c];
    }
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0), cn = AT(i, M - 1);
    float gam = -by[c0], alpha = cy[cn], beta = ay[c0];
    by[c0] -= gam; by[cn] -= alpha * beta / gam;
    for (int j = 0; j < M; j++) {
      int c = c0 + j;
      float m = by[c] - (j ? ay[c] * cyw[c - 1] : 0);
      by[c] = 1 / m; cyw[c] = cy[c] * by[c];
    }
    float *z = cyz + c0;
    for (int j = 0; j < M; j++) {
      float rhs = j == 0 ? gam : j == M - 1 ? alpha : 0;
      z[j] = (rhs - (j ? ay[c0 + j] * z[j - 1] : 0)) * by[c0 + j];
    }
    for (int j = M - 2; j >= 0; j--) z[j] -= cyw[c0 + j] * z[j + 1];
    float w = beta / gam, den = 1 / (1 + z[0] + w * z[M - 1]);
    /* solution = y - (y0 + w y_last) den z ; keep w and den in the halo */
    cyz[c0 - 1] = w; cyz[c0 - 2] = den;
  }
}

EXPORT(init) void surf_init(int n, int m, float dx_, float dt_, float cd_, float tau) {
  N = n; M = m; dx = dx_; dt = dt_; cd = cd_; meanTau = tau; now = 0; NW = 0;
  for (int c = 0; c < SIZE; c++) d[c] = 1;
}

/* Call after writing the depths and surf_bed, to start from still water. */
EXPORT(still) void surf_still(void) {
  for (int c = 0; c < SIZE; c++) {
    e[c] = fmax2(0, -d[c]);
    p[c] = q[c] = us[c] = vs[c] = u[c] = v[c] = nu[c] = age[c] = foam[c] = 0;
    um[c] = vm[c] = em[c] = bm[c] = et[c] = 0;
  }
  now = since = 0;
}

/* Start a fresh average of current, water level and foam. */
EXPORT(average) void surf_average(void) { since = now; }

EXPORT(setwaves) void surf_setwaves(int n) {
  NW = n;
  for (int w = 0; w < n; w++) {
    float k2 = wkx[w] * wkx[w] + wky[w] * wky[w];
    wcp[w] = ww[w] * wkx[w] / k2; wcq[w] = ww[w] * wky[w] / k2;
    sincos_(wkx[w] * dx, wsx + w, wcx + w);
    sincos_(wky[w] * dx, wsy + w, wcy + w);
  }
}

static void waveZone(void) {
  static TLS float te[S], tp[S], tq[S], c0[S], s0[S];
  static TLS float cw[MAXW], sw[MAXW];
  float start = fmin2(now / 12, 1);
  for (int w = 0; w < NW; w++) sincos_(wph[w] - ww[w] * now, sw + w, cw + w);
  for (int i = 0; i < ZONE; i++) {
    float r = 1 - (float)i / ZONE;
    r = r * r * r; r = r * dt / 0.35f; if (r > 1) r = 1;
    for (int j = 0; j < M; j++) te[j] = tp[j] = tq[j] = 0;
    for (int w = 0; w < NW; w++) {
      float cc = cw[w], ss = sw[w], a = wa[w] * start;
      for (int j = 0; j < M; j++) {
        float el = a * cc;
        te[j] += el; tp[j] += wcp[w] * el; tq[j] += wcq[w] * el;
        float t = cc * wcy[w] - ss * wsy[w];
        ss = ss * wcy[w] + cc * wsy[w]; cc = t;
      }
      float t = cw[w] * wcx[w] - sw[w] * wsx[w];
      sw[w] = sw[w] * wcx[w] + cw[w] * wsx[w]; cw[w] = t;
    }
    int c = AT(i, 0);
    for (int j = 0; j < M; j++) {
      e[c + j] += r * (te[j] - e[c + j]);
      p[c + j] += r * (tp[j] - p[c + j]);
      q[c + j] += r * (tq[j] - q[c + j]);
    }
  }
}

/* The dispersive momentum (us, vs) is the flux (p, q) filtered by
 * (1 - K dxx)(1 - K dyy). For nearly irrotational waves q_xy = p_yy, so this
 * matches the Madsen-Sorensen operator up to K^2 kx^2 ky^2, and it inverts
 * exactly with one sweep in each direction. */
static void filter(const float *in, float *out) {
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0);
    #pragma GCC ivdep
    for (int c = c0; c < c0 + M; c++) tmp[c] = in[c] + oy[c] * (in[c + 1] + in[c - 1] - 2 * in[c]) + sy[c] * (in[c + 1] - in[c - 1]);
  }
  wrap(tmp);
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0);
    #pragma GCC ivdep
    for (int c = c0; c < c0 + M; c++) out[c] = tmp[c] + ox[c] * ((i < N - 1 ? tmp[c + S] : 0) + (i ? tmp[c - S] : 0) - 2 * tmp[c])
      + sx[c] * ((i < N - 1 ? tmp[c + S] : 0) - (i ? tmp[c - S] : 0));
  }
}
static void pack(void) { wrap(p); wrap(q); filter(p, us); filter(q, vs); }

static void solve(const float *in, float *out) {
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0);
    #pragma GCC ivdep
    for (int c = c0; c < c0 + M; c++) out[c] = (in[c] - (i ? ax[c] * out[c - S] : 0)) * bx[c];
  }
  for (int i = N - 2; i >= 0; i--) {
    int c0 = AT(i, 0);
    #pragma GCC ivdep
    for (int c = c0; c < c0 + M; c++) out[c] -= cx[c] * out[c + S];
  }
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0);
    if (flat[i]) continue;
    float *y = out + c0, *a = ay + c0, *b = by + c0, *cc = cyw + c0, *z = cyz + c0;
    float t = y[0] = y[0] * b[0];
    for (int j = 1; j < M; j++) y[j] = t = (y[j] - a[j] * t) * b[j];
    for (int j = M - 2; j >= 0; j--) y[j] = t = y[j] - cc[j] * t;
    float m = (y[0] + z[-1] * y[M - 1]) * z[-2];
    for (int j = 0; j < M; j++) y[j] -= m * z[j];
  }
}
static void unpack(void) { solve(us, p); solve(vs, q); }

/* fifth-order WENO-Z value at the right face of cell 0 */
static inline float weno(float a, float b, float c, float dd, float ee) {
  float q0 = (2 * a - 7 * b + 11 * c), q1 = (-b + 5 * c + 2 * dd), q2 = (2 * c + 5 * dd - ee);
  float s0 = a - 2 * b + c, s1 = b - 2 * c + dd, s2 = c - 2 * dd + ee;
  float t0 = a - 4 * b + 3 * c, t1 = b - dd, t2 = 3 * c - 4 * dd + ee;
  float b0 = 13 / 12.f * s0 * s0 + .25f * t0 * t0, b1 = 13 / 12.f * s1 * s1 + .25f * t1 * t1,
        b2 = 13 / 12.f * s2 * s2 + .25f * t2 * t2;
  float t = fabsf(b0 - b2), k = 1e-7f;
  float w0 = 0.1f * (1 + t / (b0 + k)), w1 = 0.6f * (1 + t / (b1 + k)), w2 = 0.3f * (1 + t / (b2 + k));
  return (w0 * q0 + w1 * q1 + w2 * q2) / (6 * (w0 + w1 + w2));
}

/* Fluxes through the faces between cell c and c + s, for normal speed un and
 * transverse speed ut. Leaves face states behind for the bed-slope term. */
static void faces(int s, const float *un, const float *ut, float *fn, float *ft) {
  int i0 = s == S ? -1 : 0, j0 = s == S ? 0 : -1;
  for (int i = i0; i < N; i++) {
    int c0 = AT(i, j0), c1 = AT(i, M);
    #pragma GCC ivdep
    for (int c = c0; c < c1; c++) {
      float lo = fmin2(fmin2(fmin2(h[c - 2 * s], h[c - s]), fmin2(h[c], h[c + s])), fmin2(h[c + 2 * s], h[c + 3 * s]));
      int smooth = lo > HSH;
      float bf = smooth ? -.5f * (d[c] + d[c + s]) : fmax2(-d[c], -d[c + s]);
      float el = weno(e[c - 2 * s], e[c - s], e[c], e[c + s], e[c + 2 * s]);
      float er = weno(e[c + 3 * s], e[c + 2 * s], e[c + s], e[c], e[c - s]);
      float ul = weno(un[c - 2 * s], un[c - s], un[c], un[c + s], un[c + 2 * s]);
      float ur = weno(un[c + 3 * s], un[c + 2 * s], un[c + s], un[c], un[c - s]);
      float vl = weno(ut[c - 2 * s], ut[c - s], ut[c], ut[c + s], ut[c + 2 * s]);
      float vr = weno(ut[c + 3 * s], ut[c + 2 * s], ut[c + s], ut[c], ut[c - s]);
      el = smooth ? el : e[c]; er = smooth ? er : e[c + s];
      ul = smooth ? ul : un[c]; ur = smooth ? ur : un[c + s];
      vl = smooth ? vl : ut[c]; vr = smooth ? vr : ut[c + s];
      float hl = fmax2(el - bf, 0), hr = fmax2(er - bf, 0);
      float al = sqrtf(g * hl), ar = sqrtf(g * hr);
      float sl = fmin2(fmin2(ul - al, ur - ar), 0), sr = fmax2(fmax2(ul + al, ur + ar), 0);
      float w = 1 / (sr - sl + 1e-6f);
      float ml = hl * ul, mr = hr * ur;
      float pl = ml * ul + .5f * g * hl * hl, pr = mr * ur + .5f * g * hr * hr;
      /* surface difference, not depth difference: exact for water at rest */
      float mass = (sr * ml - sl * mr + sl * sr * (hr - hl)) * w;
      fe[c] = mass;
      fn[c] = (sr * pl - sl * pr + sl * sr * (mr - ml)) * w;
      ft[c] = mass * (mass > 0 ? vl : vr);
      eL[c] = el; eR[c] = er; hL[c] = hl; hR[c] = hr;
    }
  }
}

static void slope(int s, const float *fn, const float *ft, float *rn, float *rt) {
  float r = 1 / dx;
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0);
    #pragma GCC ivdep
    for (int c = c0; c < c0 + M; c++) {
      int b = c - s;
      re[c] -= (fe[c] - fe[b]) * r;
      float right = fn[c] - .5f * g * hL[c] * hL[c], left = fn[b] - .5f * g * hR[b] * hR[b];
      rn[c] -= (right - left + .5f * g * (hL[c] + hR[b]) * (eL[c] - eR[b])) * r;
      rt[c] -= (ft[c] - ft[b]) * r;
    }
  }
}

static void rates(void) {
  wrap(e); wrap(p); wrap(q);
  for (int c = 0; c < NR * S; c++) {
    h[c] = fmax2(e[c] + d[c], 0);
    float hh = h[c], k = hh > HMIN ? 2 * hh / (hh * hh + fmax2(hh * hh, 0.0025f)) : 0;
    u[c] = fmax2(fmin2(p[c] * k, 6), -6); v[c] = fmax2(fmin2(q[c] * k, 6), -6);
    re[c] = ru[c] = rv[c] = 0;
  }
  faces(S, u, v, fu, fv); slope(S, fu, fv, ru, rv);
  faces(1, v, u, fv, fu); slope(1, fv, fu, rv, ru);

  float r = 1 / (2 * dx), r2 = 1 / (dx * dx);
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0);
    for (int c = c0; c < c0 + M; c++) {
      exx[c] = (e[c + S] - 2 * e[c] + e[c - S]) * r2;
      eyy[c] = (e[c + 1] - 2 * e[c] + e[c - 1]) * r2;
      exy[c] = (e[c + S + 1] - e[c + S - 1] - e[c - S + 1] + e[c - S - 1]) * r * r;
    }
  }
  wrap(exx); wrap(eyy);
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0);
    #pragma GCC ivdep
    for (int c = c0; c < c0 + M; c++) {
      float dc = fmax2(d[c], 0), k = disp[c] * BB * g * dc * dc;
      ru[c] += k * (dc * (exx[c + S] - exx[c - S] + eyy[c + S] - eyy[c - S]) * r
                    + dx_d[c] * (2 * exx[c] + eyy[c]) + dy_d[c] * exy[c]);
      rv[c] += k * (dc * (exx[c + 1] - exx[c - 1] + eyy[c + 1] - eyy[c - 1]) * r
                    + dy_d[c] * (2 * eyy[c] + exx[c]) + dx_d[c] * exy[c]);
      /* breaking and background mixing */
      float a = nu[c];
      ru[c] += .5f * r2 * ((a + nu[c + S]) * (p[c + S] - p[c]) - (a + nu[c - S]) * (p[c] - p[c - S])
                         + (a + nu[c + 1]) * (p[c + 1] - p[c]) - (a + nu[c - 1]) * (p[c] - p[c - 1]));
      rv[c] += .5f * r2 * ((a + nu[c + S]) * (q[c + S] - q[c]) - (a + nu[c - S]) * (q[c] - q[c - S])
                         + (a + nu[c + 1]) * (q[c + 1] - q[c]) - (a + nu[c - 1]) * (q[c] - q[c - 1]));
    }
  }
}

static void breaking(void) {
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0);
    #pragma GCC ivdep
    for (int c = c0; c < c0 + M; c++) {
      float hh = fmax2(h[c], .05f), cs = sqrtf(g * hh), rise = re[c];
      et[c] = rise;
      float T = 5 * sqrtf(hh / g), on = age[c] > 0;
      float lim = on ? cs * (0.35f - 0.2f * fmin2(age[c] / T, 1)) : 0.35f * cs;
      int brk = rise > lim && hh > 0.08f;
      /* the breaker moves, so let its age travel through the neighbours */
      age[c] = brk ? age[c] + dt : 0;
      float B = brk ? fmin2(rise / lim - 1, 1) : 0;
      if (age[c] > 3 * T) B *= .7f;
      tmp[c] = fmin2(1.44f * B * hh * rise, 0.2f * dx * dx / dt);
    }
  }
  wrap(tmp); wrap(age);
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0);
    #pragma GCC ivdep
    for (int c = c0; c < c0 + M; c++) {
      float a = .25f * tmp[c] + .125f * (tmp[c - 1] + tmp[c + 1] + tmp[c - S] + tmp[c + S])
              + .0625f * (tmp[c - S - 1] + tmp[c - S + 1] + tmp[c + S - 1] + tmp[c + S + 1]);
      nu[c] = a + 0.02f * fmin2(h[c], 1);
      /* a breaker moving onshore hands its age to the cell in front of it */
      fnew[c] = fmax2(age[c], fmax2(age[c - S], fmax2(age[c - 1], age[c + 1])) * .98f);
    }
  }
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0);
    for (int c = c0; c < c0 + M; c++) age[c] = fnew[c];
  }
  wrap(nu);
}

/* Foam is made by breaking, carried by the water and fades in seconds. */
static void surfaceFoam(void) {
  wrap(foam);
  float k = dt / dx, fade = 1 - dt / 7.0f;
  float mt = dt / fmax2(fmin2(meanTau, (float)(now - since) + dt), dt);
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0);
    #pragma GCC ivdep
    for (int c = c0; c < c0 + M; c++) {
      float a = u[c] * k, b = v[c] * k;
      float f = foam[c] - (a > 0 ? a * (foam[c] - foam[c - S]) : a * (foam[c + S] - foam[c]))
                        - (b > 0 ? b * (foam[c] - foam[c - 1]) : b * (foam[c + 1] - foam[c]));
      float steep = et[c] / sqrtf(g * fmax2(h[c], .1f));
      float make = 6 * fmin2(fmax2(steep - .11f - .02f * fmax2(h[c] - 2, 0), 0), .35f) + (nu[c] > .05f ? .8f : 0);
      f = f * fade + dt * fmax2(make, 0) * (1 - f);
      fnew[c] = h[c] > .02f ? fmin2(fmax2(f, 0), 1) : 0;
      um[c] += mt * (u[c] - um[c]); vm[c] += mt * (v[c] - vm[c]);
      em[c] += mt * (e[c] - em[c]); bm[c] += mt * (f - bm[c]);
    }
  }
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0);
    for (int c = c0; c < c0 + M; c++) foam[c] = fnew[c];
  }
}

static void stage(float a, float b) {
  /* x = a x0 + b (x + dt rate) */
  rates();
  for (int i = 0; i < N; i++) {
    int c0 = AT(i, 0);
    #pragma GCC ivdep
    for (int c = c0; c < c0 + M; c++) {
      e[c] = a * e0[c] + b * (e[c] + dt * re[c]);
      us[c] = a * us0[c] + b * (us[c] + dt * ru[c]);
      vs[c] = a * vs0[c] + b * (vs[c] + dt * rv[c]);
      e[c] = fmax2(e[c], -d[c]);
    }
  }
  unpack();
}

EXPORT(step) void surf_step(int n) {
  while (n--) {
    waveZone();
    pack();
    for (int c = 0; c < NR * S; c++) { e0[c] = e[c]; us0[c] = us[c]; vs0[c] = vs[c]; }
    stage(0, 1);
    breaking();
    stage(.75f, .25f);
    stage(1 / 3.f, 2 / 3.f);
    for (int i = 0; i < N; i++) {
      int c0 = AT(i, 0);
      #pragma GCC ivdep
      for (int c = c0; c < c0 + M; c++) {
        float hh = e[c] + d[c];
        float w = sqrtf(u[c] * u[c] + v[c] * v[c]);
        float k = hh > HMIN ? 1 / (1 + dt * cd * w / fmax2(hh, .05f)) : 0;
        p[c] *= k; q[c] *= k;
      }
    }
    surfaceFoam();
    now += dt;
  }
}
