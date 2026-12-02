/* Heimat in the browser: a small freestanding C library for the WebAssembly
 * build of the instrument. Memory, strings, numbers, formatted text, a file
 * system in memory (the page puts WAV files in and takes saved reels and
 * patches out) and the handful of math functions the DSP uses.
 *
 * Written for Heimat; MIT License. Nothing here is fast for its own sake:
 * the audio path only calls the math functions, the rest runs on loads,
 * saves and parameter changes. */
#include "hmlibc.h"

int errno;

/* ------------------------------------------------------------- imports */
__attribute__((import_module("env"), import_name("js_now_ms"))) double js_now_ms(void);
__attribute__((import_module("env"), import_name("js_file_written"))) void js_file_written(const char *path, int len);

/* ------------------------------------------------------------- memory
 * A boundary-tag heap on top of memory.grow: each block has its size at
 * both ends (low bit: in use), free blocks sit on one list, first fit,
 * neighbours merge on free. A few large blocks (the reels) and many small
 * ones; that is all it needs to be good at. */
extern unsigned char __heap_base;
typedef struct fb { size_t size; struct fb *prev, *next; } fb_t;   /* a free block's head */
#define HDR sizeof(size_t)
#define MINB 48
static unsigned char *heap_lo, *heap_hi;
static fb_t *free_list;

static size_t bsize(void *b) { return *(size_t *)b & ~(size_t)15; }
static int bused(void *b) { return (int)(*(size_t *)b & 1); }
static void bset(void *b, size_t sz, int used)
{
    *(size_t *)b = sz | (size_t)used;
    *(size_t *)((unsigned char *)b + sz - HDR) = sz | (size_t)used;
}
static void fl_remove(fb_t *b)
{
    if (b->prev) b->prev->next = b->next; else free_list = b->next;
    if (b->next) b->next->prev = b->prev;
}
static void fl_push(fb_t *b)
{
    b->prev = 0; b->next = free_list;
    if (free_list) free_list->prev = b;
    free_list = b;
}
static void *heap_merge_free(unsigned char *b, size_t sz)
{
    if (b + sz < heap_hi && !bused(b + sz)) {                    /* the next block */
        size_t n = bsize(b + sz);
        fl_remove((fb_t *)(b + sz));
        sz += n;
    }
    if (b > heap_lo) {                                           /* the previous block */
        size_t pt = *(size_t *)(b - HDR);
        if (!(pt & 1)) {
            size_t p = pt & ~(size_t)15;
            fl_remove((fb_t *)(b - p));
            b -= p; sz += p;
        }
    }
    bset(b, sz, 0);
    fl_push((fb_t *)b);
    return b;
}
static int heap_grow(size_t need)
{
    if (!heap_lo) {
        heap_lo = heap_hi = (unsigned char *)(((uintptr_t)&__heap_base + 15) & ~(uintptr_t)15);
        size_t top = __builtin_wasm_memory_size(0) * 65536u;
        if ((size_t)heap_lo + MINB <= top) {
            size_t sz = (top - (size_t)heap_lo) & ~(size_t)15;
            heap_hi = heap_lo + sz;
            bset(heap_lo, sz, 0);
            fl_push((fb_t *)heap_lo);
            if (sz >= need) return 1;
        }
    }
    size_t pages = (need + 65535u + 64u) / 65536u;
    if (pages < 16) pages = 16;                                  /* grow by 1 MB at least */
    size_t old = __builtin_wasm_memory_grow(0, pages);
    if (old == (size_t)-1) return 0;
    unsigned char *b = heap_hi;
    size_t sz = pages * 65536u;
    if ((size_t)old * 65536u != (size_t)heap_hi) {               /* the new pages start beyond the heap */
        b = (unsigned char *)((old * 65536u + 15) & ~(size_t)15);
        sz = (old + pages) * 65536u - (size_t)b;
        sz &= ~(size_t)15;
        if (b > heap_hi) {                                       /* a gap: mark it used forever */
            size_t gap = (size_t)(b - heap_hi);
            if (gap >= 2 * HDR) bset(heap_hi, gap, 1);
        }
    }
    heap_hi = b + sz;
    heap_merge_free(b, sz);
    return 1;
}
void *malloc(size_t n)
{
    if (n == 0) n = 1;
    size_t sz = (n + 2 * HDR + 15) & ~(size_t)15;
    if (sz < MINB) sz = MINB;
    for (int pass = 0; pass < 2; pass++) {
        for (fb_t *b = free_list; b; b = b->next) {
            size_t bs = bsize(b);
            if (bs < sz) continue;
            fl_remove(b);
            if (bs - sz >= MINB) {
                bset((unsigned char *)b + sz, bs - sz, 0);
                fl_push((fb_t *)((unsigned char *)b + sz));
                bs = sz;
            }
            bset(b, bs, 1);
            return (unsigned char *)b + HDR;
        }
        if (!heap_grow(sz)) return 0;
    }
    return 0;
}
void free(void *p)
{
    if (!p) return;
    unsigned char *b = (unsigned char *)p - HDR;
    heap_merge_free(b, bsize(b));
}
void *calloc(size_t a, size_t b)
{
    size_t n = a * b;
    if (b && n / b != a) return 0;
    void *p = malloc(n);
    if (p) memset(p, 0, n);
    return p;
}
void *realloc(void *p, size_t n)
{
    if (!p) return malloc(n);
    size_t have = bsize((unsigned char *)p - HDR) - 2 * HDR;
    if (n <= have) return p;
    void *q = malloc(n);
    if (!q) return 0;
    memcpy(q, p, have);
    free(p);
    return q;
}

/* ------------------------------------------------------------- strings */
void *memcpy(void *d, const void *s, size_t n) { __builtin_memcpy(d, s, n); return d; }
void *memmove(void *d, const void *s, size_t n) { __builtin_memmove(d, s, n); return d; }
void *memset(void *d, int c, size_t n) { __builtin_memset(d, c, n); return d; }
int memcmp(const void *a, const void *b, size_t n)
{
    const unsigned char *x = a, *y = b;
    for (size_t i = 0; i < n; i++) if (x[i] != y[i]) return x[i] < y[i] ? -1 : 1;
    return 0;
}
size_t strlen(const char *s) { const char *p = s; while (*p) p++; return (size_t)(p - s); }
int strcmp(const char *a, const char *b)
{
    while (*a && *a == *b) { a++; b++; }
    return (unsigned char)*a - (unsigned char)*b;
}
int strncmp(const char *a, const char *b, size_t n)
{
    for (; n; n--, a++, b++) { if (*a != *b || !*a) return (unsigned char)*a - (unsigned char)*b; }
    return 0;
}
char *strchr(const char *s, int c)
{
    for (;; s++) { if (*s == (char)c) return (char *)s; if (!*s) return 0; }
}
char *strrchr(const char *s, int c)
{
    const char *r = 0;
    for (;; s++) { if (*s == (char)c) r = s; if (!*s) return (char *)r; }
}
char *strstr(const char *h, const char *n)
{
    size_t k = strlen(n);
    if (!k) return (char *)h;
    for (; *h; h++) if (*h == *n && strncmp(h, n, k) == 0) return (char *)h;
    return 0;
}
char *strcpy(char *d, const char *s) { char *r = d; while ((*d++ = *s++)) {} return r; }
char *strncpy(char *d, const char *s, size_t n)
{
    size_t i = 0;
    for (; i < n && s[i]; i++) d[i] = s[i];
    for (; i < n; i++) d[i] = 0;
    return d;
}

/* ------------------------------------------------------------- numbers */
static int is_space(int c) { return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f' || c == '\v'; }
static int is_digit(int c) { return c >= '0' && c <= '9'; }
unsigned long strtoul(const char *s, char **end, int base)
{
    while (is_space(*s)) s++;
    int neg = 0;
    if (*s == '+' || *s == '-') neg = *s++ == '-';
    if ((base == 0 || base == 16) && s[0] == '0' && (s[1] == 'x' || s[1] == 'X')) { s += 2; base = 16; }
    if (base == 0) base = 10;
    unsigned long v = 0;
    for (;; s++) {
        int d = is_digit(*s) ? *s - '0' : (*s >= 'a' && *s <= 'z') ? *s - 'a' + 10 : (*s >= 'A' && *s <= 'Z') ? *s - 'A' + 10 : 99;
        if (d >= base) break;
        v = v * (unsigned long)base + (unsigned long)d;
    }
    if (end) *end = (char *)s;
    return neg ? (unsigned long)(-(long)v) : v;
}
long strtol(const char *s, char **end, int base)
{
    while (is_space(*s)) s++;
    if (*s == '-') return -(long)strtoul(s + 1, end, base);
    if (*s == '+') s++;
    return (long)strtoul(s, end, base);
}
int atoi(const char *s) { return (int)strtol(s, 0, 10); }
double strtod(const char *s, char **end)
{
    const char *p = s;
    while (is_space(*p)) p++;
    int neg = 0;
    if (*p == '+' || *p == '-') neg = *p++ == '-';
    double v = 0.0;
    int any = 0;
    while (is_digit(*p)) { v = v * 10.0 + (*p++ - '0'); any = 1; }
    if (*p == '.') {
        p++;
        double f = 0.1;
        while (is_digit(*p)) { v += (*p++ - '0') * f; f *= 0.1; any = 1; }
    }
    if (any && (*p == 'e' || *p == 'E')) {
        const char *q = p + 1;
        int en = 0, e = 0;
        if (*q == '+' || *q == '-') en = *q++ == '-';
        if (is_digit(*q)) {
            while (is_digit(*q)) e = e * 10 + (*q++ - '0');
            double m = 1.0;
            while (e-- > 0) m *= 10.0;
            v = en ? v / m : v * m;
            p = q;
        }
    }
    if (end) *end = (char *)(any ? p : s);
    return neg ? -v : v;
}
double atof(const char *s) { return strtod(s, 0); }
float strtof(const char *s, char **end) { return (float)strtod(s, end); }
int abs(int x) { return x < 0 ? -x : x; }
void qsort(void *base, size_t n, size_t sz, int (*cmp)(const void *, const void *))
{
    unsigned char *a = base, tmp[64];
    if (sz > sizeof tmp) return;
    for (size_t i = 1; i < n; i++) {                             /* insertion sort: n is a few hundred at most */
        memcpy(tmp, a + i * sz, sz);
        size_t j = i;
        while (j > 0 && cmp(a + (j - 1) * sz, tmp) > 0) { memcpy(a + j * sz, a + (j - 1) * sz, sz); j--; }
        memcpy(a + j * sz, tmp, sz);
    }
}
char *getenv(const char *name)
{
    if (strcmp(name, "HEIMAT_DATA_DIR") == 0) return "/data";
    if (strcmp(name, "HEIMAT_SAVE_DIR") == 0) return "/saved";
    return 0;
}

/* ------------------------------------------------------------- formatted text */
typedef struct { char *b; size_t cap, len; } out_t;
static void put(out_t *o, char c) { if (o->len + 1 < o->cap) o->b[o->len] = c; o->len++; }
static void put_pad(out_t *o, const char *s, int n, int width, int left, char padc)
{
    int padn = width > n ? width - n : 0;
    if (!left && padc == '0' && n > 0 && (s[0] == '-' || s[0] == '+')) { put(o, s[0]); s++; n--; }
    if (!left) while (padn-- > 0) put(o, padc);
    for (int i = 0; i < n; i++) put(o, s[i]);
    if (left) while (padn-- > 0) put(o, ' ');
}
static int fmt_u(char *t, unsigned long long v, int base, int upper)
{
    char r[32]; int n = 0;
    do { int d = (int)(v % (unsigned)base); r[n++] = (char)(d < 10 ? '0' + d : (upper ? 'A' : 'a') + d - 10); v /= (unsigned)base; } while (v);
    for (int i = 0; i < n; i++) t[i] = r[n - 1 - i];
    return n;
}
static int fmt_f(char *t, double v, int prec)
{
    int n = 0;
    if (v != v) { t[0] = 'n'; t[1] = 'a'; t[2] = 'n'; return 3; }
    if (v < 0 || (v == 0 && __builtin_signbit(v))) { t[n++] = '-'; v = -v; }
    if (v > 1e18) { t[n++] = 'i'; t[n++] = 'n'; t[n++] = 'f'; return n; }
    if (prec > 9) prec = 9;
    double scale = 1.0;
    for (int i = 0; i < prec; i++) scale *= 10.0;
    double r = v * scale + 0.5;
    unsigned long long whole = (unsigned long long)(r / scale);
    unsigned long long frac = (unsigned long long)r - whole * (unsigned long long)scale;
    if (frac >= (unsigned long long)scale) { whole++; frac -= (unsigned long long)scale; }
    n += fmt_u(t + n, whole, 10, 0);
    if (prec > 0) {
        t[n++] = '.';
        char fr[16]; int k = fmt_u(fr, frac, 10, 0);
        for (int i = k; i < prec; i++) t[n++] = '0';
        for (int i = 0; i < k; i++) t[n++] = fr[i];
    }
    return n;
}
int vsnprintf(char *buf, size_t cap, const char *fmt, va_list ap)
{
    out_t o = { buf, cap, 0 };
    for (const char *f = fmt; *f; f++) {
        if (*f != '%') { put(&o, *f); continue; }
        f++;
        int left = 0, plus = 0; char padc = ' ';
        for (;; f++) {
            if (*f == '-') left = 1; else if (*f == '0') padc = '0'; else if (*f == '+') plus = 1; else if (*f == ' ') {} else break;
        }
        int width = 0, prec = -1;
        if (*f == '*') { width = va_arg(ap, int); f++; }
        while (is_digit(*f)) width = width * 10 + (*f++ - '0');
        if (*f == '.') {
            f++; prec = 0;
            if (*f == '*') { prec = va_arg(ap, int); f++; }
            while (is_digit(*f)) prec = prec * 10 + (*f++ - '0');
        }
        int lng = 0;
        while (*f == 'l' || *f == 'z' || *f == 'h') { if (*f != 'h') lng++; f++; }
        char t[64]; int n = 0;
        switch (*f) {
        case 'd': case 'i': {
            long long v = lng >= 2 ? va_arg(ap, long long) : lng ? va_arg(ap, long) : va_arg(ap, int);
            if (v < 0) { t[n++] = '-'; n += fmt_u(t + n, (unsigned long long)(-v), 10, 0); }
            else { if (plus) t[n++] = '+'; n += fmt_u(t + n, (unsigned long long)v, 10, 0); }
            put_pad(&o, t, n, width, left, padc);
            break;
        }
        case 'u': case 'x': case 'X': {
            unsigned long long v = lng >= 2 ? va_arg(ap, unsigned long long) : lng ? va_arg(ap, unsigned long) : va_arg(ap, unsigned);
            n = fmt_u(t, v, *f == 'u' ? 10 : 16, *f == 'X');
            put_pad(&o, t, n, width, left, padc);
            break;
        }
        case 'p': { t[0] = '0'; t[1] = 'x'; n = 2 + fmt_u(t + 2, (uintptr_t)va_arg(ap, void *), 16, 0); put_pad(&o, t, n, width, left, ' '); break; }
        case 'f': case 'F': case 'g': case 'e': {
            double v = va_arg(ap, double);
            n = fmt_f(t, v, prec < 0 ? 6 : prec);
            if (*f == 'g') {                                    /* %g: no trailing zeros */
                char *dot = 0; for (int i = 0; i < n; i++) if (t[i] == '.') dot = t + i;
                if (dot) { while (n > 0 && t[n - 1] == '0') n--; if (t[n - 1] == '.') n--; }
            }
            if (plus && v >= 0) { memmove(t + 1, t, (size_t)n); t[0] = '+'; n++; }
            put_pad(&o, t, n, width, left, padc);
            break;
        }
        case 's': {
            const char *s = va_arg(ap, const char *);
            if (!s) s = "(null)";
            int k = (int)strlen(s);
            if (prec >= 0 && k > prec) k = prec;
            put_pad(&o, s, k, width, left, ' ');
            break;
        }
        case 'c': t[0] = (char)va_arg(ap, int); put_pad(&o, t, 1, width, left, ' '); break;
        case '%': put(&o, '%'); break;
        default: if (!*f) f--; break;
        }
    }
    if (o.cap) o.b[o.len < o.cap ? o.len : o.cap - 1] = 0;
    return (int)o.len;
}
int snprintf(char *buf, size_t n, const char *fmt, ...)
{
    va_list ap; va_start(ap, fmt);
    int r = vsnprintf(buf, n, fmt, ap);
    va_end(ap);
    return r;
}
/* %d, %u, %f, %Ns and %N[^chars]: what the DSP parses */
int sscanf(const char *s, const char *fmt, ...)
{
    va_list ap; va_start(ap, fmt);
    int got = 0;
    for (const char *f = fmt; *f; f++) {
        if (is_space(*f)) { while (is_space(*s)) s++; continue; }
        if (*f != '%') { if (*s != *f) break; s++; continue; }
        f++;
        int width = 0;
        while (is_digit(*f)) width = width * 10 + (*f++ - '0');
        if (*f == 'l') f++;
        if (*f == 'd' || *f == 'i' || *f == 'u') {
            char *e; long v = strtol(s, &e, 10);
            if (e == s) break;
            *va_arg(ap, int *) = (int)v; s = e; got++;
        } else if (*f == 'f') {
            char *e; double v = strtod(s, &e);
            if (e == s) break;
            *va_arg(ap, float *) = (float)v; s = e; got++;
        } else if (*f == 's') {
            while (is_space(*s)) s++;
            if (!*s) break;
            char *d = va_arg(ap, char *);
            int k = 0;
            while (*s && !is_space(*s) && (!width || k < width)) d[k++] = *s++;
            d[k] = 0; got++;
        } else if (*f == '[') {
            f++;
            int neg = 0;
            if (*f == '^') { neg = 1; f++; }
            const char *set = f;
            while (*f && *f != ']') f++;
            int setn = (int)(f - set);
            char *d = va_arg(ap, char *);
            int k = 0;
            while (*s && (!width || k < width)) {
                int in = 0;
                for (int i = 0; i < setn; i++) if (set[i] == *s) in = 1;
                if (in == neg) break;
                d[k++] = *s++;
            }
            if (!k) break;
            d[k] = 0; got++;
        } else break;
    }
    va_end(ap);
    return got;
}

/* ------------------------------------------------------------- files
 * Every file lives in memory, by path. The page writes into it (a WAV to
 * load, the saved settings and patches it kept) through hm_vfs_put, and is
 * told of every file the instrument writes (js_file_written), so it can keep
 * settings and patches and hand saved reels to the person. */
#define VFS_MAX 96
typedef struct { char path[256]; unsigned char *data; size_t size, cap; int used; } vnode_t;
static vnode_t vfs[VFS_MAX];
struct hm_file { int node; size_t pos; int write, open; };
static struct hm_file files[16];

static int vfs_find(const char *p)
{
    for (int i = 0; i < VFS_MAX; i++) if (vfs[i].used && strcmp(vfs[i].path, p) == 0) return i;
    return -1;
}
static int vfs_make(const char *p)
{
    int i = vfs_find(p);
    if (i >= 0) { vfs[i].size = 0; return i; }
    for (i = 0; i < VFS_MAX; i++) if (!vfs[i].used) {
        vfs[i].used = 1; vfs[i].data = 0; vfs[i].size = vfs[i].cap = 0;
        snprintf(vfs[i].path, sizeof vfs[i].path, "%s", p);
        return i;
    }
    return -1;
}
static void vfs_drop(int i) { free(vfs[i].data); vfs[i].data = 0; vfs[i].size = vfs[i].cap = 0; vfs[i].used = 0; }

/* the page: room for a file of n bytes at path; returns where to write it */
__attribute__((export_name("hm_vfs_put"))) unsigned char *hm_vfs_put(const char *path, size_t n)
{
    int i = vfs_make(path);
    if (i < 0) return 0;
    if (vfs[i].cap < n) {
        free(vfs[i].data);
        vfs[i].data = malloc(n ? n : 1);
        vfs[i].cap = vfs[i].data ? n : 0;
        if (!vfs[i].data) { vfs_drop(i); return 0; }
    }
    vfs[i].size = n;
    return vfs[i].data;
}
/* the page: where a file is (0 if none); its size goes to *n */
__attribute__((export_name("hm_vfs_get"))) unsigned char *hm_vfs_get(const char *path, size_t *n)
{
    int i = vfs_find(path);
    if (i < 0) { *n = 0; return 0; }
    *n = vfs[i].size;
    return vfs[i].data ? vfs[i].data : (unsigned char *)"";
}
/* the page: forget a file's content, keep its name (so "auto" names move on) */
__attribute__((export_name("hm_vfs_empty"))) void hm_vfs_empty(const char *path)
{
    int i = vfs_find(path);
    if (i < 0) return;
    free(vfs[i].data); vfs[i].data = 0; vfs[i].size = vfs[i].cap = 0;
}
__attribute__((export_name("hm_vfs_del"))) void hm_vfs_del(const char *path) { int i = vfs_find(path); if (i >= 0) vfs_drop(i); }
__attribute__((export_name("hm_malloc"))) void *hm_malloc(size_t n) { return malloc(n); }
__attribute__((export_name("hm_free"))) void hm_free(void *p) { free(p); }

FILE *fopen(const char *path, const char *mode)
{
    int k = -1;
    for (int i = 0; i < 16; i++) if (!files[i].open) { k = i; break; }
    if (k < 0) return 0;
    int w = mode[0] == 'w' || mode[0] == 'a';
    int n = w ? vfs_make(path) : vfs_find(path);
    if (n < 0) { errno = 2; return 0; }
    files[k].node = n; files[k].write = w; files[k].open = 1;
    files[k].pos = mode[0] == 'a' ? vfs[n].size : 0;
    return &files[k];
}
int fclose(FILE *f)
{
    if (!f || !f->open) return EOF;
    f->open = 0;
    if (f->write) js_file_written(vfs[f->node].path, (int)strlen(vfs[f->node].path));
    return 0;
}
size_t fread(void *p, size_t sz, size_t n, FILE *f)
{
    vnode_t *v = &vfs[f->node];
    size_t want = sz * n, have = f->pos < v->size ? v->size - f->pos : 0;
    if (want > have) want = have - have % (sz ? sz : 1);
    if (want) memcpy(p, v->data + f->pos, want);
    f->pos += want;
    return sz ? want / sz : 0;
}
size_t fwrite(const void *p, size_t sz, size_t n, FILE *f)
{
    vnode_t *v = &vfs[f->node];
    size_t len = sz * n, end = f->pos + len;
    if (end > v->cap) {
        size_t c = v->cap ? v->cap : 4096;
        while (c < end) c *= 2;
        unsigned char *d = realloc(v->data, c);
        if (!d) return 0;
        v->data = d; v->cap = c;
    }
    if (f->pos > v->size) memset(v->data + v->size, 0, f->pos - v->size);
    memcpy(v->data + f->pos, p, len);
    f->pos = end;
    if (end > v->size) v->size = end;
    return n;
}
int fseek(FILE *f, long off, int whence)
{
    long base = whence == SEEK_SET ? 0 : whence == SEEK_CUR ? (long)f->pos : (long)vfs[f->node].size;
    if (base + off < 0) return -1;
    f->pos = (size_t)(base + off);
    return 0;
}
long ftell(FILE *f) { return (long)f->pos; }
int fputs(const char *s, FILE *f) { return fwrite(s, 1, strlen(s), f) ? 0 : EOF; }
int fflush(FILE *f) { (void)f; return 0; }
int ferror(FILE *f) { (void)f; return 0; }
int fileno(FILE *f) { return (int)(f - files); }
int fsync(int fd) { (void)fd; return 0; }
int rename(const char *a, const char *b)
{
    int i = vfs_find(a);
    if (i < 0) return -1;
    int j = vfs_find(b);
    if (j >= 0 && j != i) vfs_drop(j);
    snprintf(vfs[i].path, sizeof vfs[i].path, "%s", b);
    js_file_written(vfs[i].path, (int)strlen(vfs[i].path));      /* the name the file is known by now */
    return 0;
}
int remove(const char *p) { int i = vfs_find(p); if (i < 0) return -1; vfs_drop(i); return 0; }
int unlink(const char *p) { return remove(p); }
int access(const char *p, int mode) { (void)mode; return vfs_find(p) >= 0 ? 0 : -1; }
int stat(const char *p, struct stat *st)
{
    int i = vfs_find(p);
    if (i < 0) return -1;
    st->st_size = (long)vfs[i].size; st->st_mode = 0100644;
    return 0;
}
int mkdir(const char *p, mode_t m) { (void)p; (void)m; return 0; }

/* ------------------------------------------------------------- time */
int clock_gettime(int clk, struct timespec *ts)
{
    (void)clk;
    double ms = js_now_ms();
    ts->tv_sec = (time_t)(ms / 1000.0);
    ts->tv_nsec = (long)((ms - (double)ts->tv_sec * 1000.0) * 1e6);
    return 0;
}
int nanosleep(const struct timespec *a, struct timespec *b) { (void)a; (void)b; return 0; }
time_t time(time_t *t) { time_t v = (time_t)(js_now_ms() / 1000.0); if (t) *t = v; return v; }

/* ------------------------------------------------------------- math
 * Double precision underneath, reduced to a small range and summed as a
 * series: plenty for audio, and the float versions round the result. */
static const double LN2 = 0.69314718055994530942, PI = 3.14159265358979323846;
static double ldexp_i(double x, int e)
{
    while (e > 1000) { x *= 0x1p1000; e -= 1000; }
    while (e < -1000) { x *= 0x1p-1000; e += 1000; }
    union { double d; uint64_t u; } k; k.u = (uint64_t)(e + 1023) << 52;
    return x * k.d;
}
double exp(double x)
{
    if (x != x) return x;
    if (x > 709.0) return __builtin_inf();
    if (x < -745.0) return 0.0;
    double kf = __builtin_rint(x / LN2);
    double r = x - kf * LN2;                                     /* |r| <= ln2 / 2 */
    double t = 1.0, s = 1.0;
    for (int i = 1; i < 16; i++) { t *= r / i; s += t; }
    return ldexp_i(s, (int)kf);
}
double exp2(double x) { return exp(x * LN2); }
double log(double x)
{
    if (x != x || x < 0.0) return __builtin_nan("");
    if (x == 0.0) return -__builtin_inf();
    if (__builtin_isinf(x)) return x;
    union { double d; uint64_t u; } k; k.d = x;
    int e = (int)((k.u >> 52) & 0x7ff);
    if (e == 0) { k.d = x * 0x1p54; e = (int)((k.u >> 52) & 0x7ff) - 54; }
    e -= 1023;
    k.u = (k.u & 0x000fffffffffffffull) | 0x3ff0000000000000ull;  /* m in [1, 2) */
    double m = k.d;
    if (m > 1.41421356237309504880) { m *= 0.5; e++; }
    double s = (m - 1.0) / (m + 1.0), s2 = s * s, t = s, sum = 0.0;
    for (int i = 1; i < 40; i += 2) { sum += t / i; t *= s2; }
    return 2.0 * sum + e * LN2;
}
double log2(double x) { return log(x) / LN2; }
double log10(double x) { return log(x) / 2.30258509299404568402; }
double pow(double x, double y)
{
    if (y == 0.0) return 1.0;
    if (x == 1.0) return 1.0;
    if (x == 0.0) return y > 0.0 ? 0.0 : __builtin_inf();
    if (x < 0.0) {
        double yi = __builtin_trunc(y);
        if (yi != y) return __builtin_nan("");
        double r = exp(y * log(-x));
        return fmod(yi, 2.0) != 0.0 ? -r : r;
    }
    return exp(y * log(x));
}
static double sin_k(double r)                                    /* |r| <= pi/4 */
{
    double r2 = r * r, t = r, s = r;
    for (int i = 1; i < 9; i++) { t *= -r2 / ((2 * i) * (2 * i + 1)); s += t; }
    return s;
}
static double cos_k(double r)
{
    double r2 = r * r, t = 1.0, s = 1.0;
    for (int i = 1; i < 9; i++) { t *= -r2 / ((2 * i - 1) * (2 * i)); s += t; }
    return s;
}
double fmod(double x, double y);
double sin(double x)
{
    if (!__builtin_isfinite(x)) return __builtin_nan("");
    double q = __builtin_rint(x / (PI / 2));
    double r = x - q * (PI / 2);
    int k = (int)(q - 4.0 * __builtin_floor(q / 4.0));
    switch (k) { case 0: return sin_k(r); case 1: return cos_k(r); case 2: return -sin_k(r); default: return -cos_k(r); }
}
double cos(double x) { return sin(x + PI / 2); }
double tan(double x) { return sin(x) / cos(x); }
double tanh(double x)
{
    if (x > 20.0) return 1.0;
    if (x < -20.0) return -1.0;
    if (x > -1e-4 && x < 1e-4) return x - x * x * x / 3.0;
    double e = exp(2.0 * x);
    return (e - 1.0) / (e + 1.0);
}
double fmod(double x, double y)
{
    if (y == 0.0 || !__builtin_isfinite(x)) return __builtin_nan("");
    return x - __builtin_trunc(x / y) * y;
}
double atan(double x)
{
    int inv = 0, neg = x < 0;
    if (neg) x = -x;
    if (x > 1.0) { x = 1.0 / x; inv = 1; }
    double r = 0.0;                                              /* atan(x) = 2 atan(x / (1 + sqrt(1 + x^2))), then the series */
    double z = x / (1.0 + __builtin_sqrt(1.0 + x * x));
    double z2 = z * z, t = z;
    for (int i = 1; i < 60; i += 2) { r += t / i; t *= -z2; }
    r *= 2.0;
    if (inv) r = PI / 2 - r;
    return neg ? -r : r;
}
double atan2(double y, double x)
{
    if (x > 0) return atan(y / x);
    if (x < 0) return y >= 0 ? atan(y / x) + PI : atan(y / x) - PI;
    return y > 0 ? PI / 2 : y < 0 ? -PI / 2 : 0.0;
}
float sinf(float x) { return (float)sin(x); }
float cosf(float x) { return (float)cos(x); }
float tanf(float x) { return (float)tan(x); }
float expf(float x) { return (float)exp(x); }
float exp2f(float x) { return (float)exp2(x); }
float logf(float x) { return (float)log(x); }
float log2f(float x) { return (float)log2(x); }
float log10f(float x) { return (float)log10(x); }
float powf(float x, float y) { return (float)pow(x, y); }
float tanhf(float x) { return (float)tanh(x); }
float fmodf(float x, float y) { return (float)fmod(x, y); }
float atanf(float x) { return (float)atan(x); }
float atan2f(float y, float x) { return (float)atan2(y, x); }
