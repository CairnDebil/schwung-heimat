/* Heimat in the browser: the few C library pieces the instrument uses,
 * for a freestanding WebAssembly build (no Emscripten, no WASI).
 * MIT License, part of Heimat. */
#ifndef HMLIBC_H
#define HMLIBC_H
#include <stddef.h>
#include <stdint.h>
#include <stdarg.h>

/* memory */
void *malloc(size_t n);
void *calloc(size_t a, size_t b);
void *realloc(void *p, size_t n);
void free(void *p);

/* strings */
void *memcpy(void *d, const void *s, size_t n);
void *memmove(void *d, const void *s, size_t n);
void *memset(void *d, int c, size_t n);
int memcmp(const void *a, const void *b, size_t n);
size_t strlen(const char *s);
int strcmp(const char *a, const char *b);
int strncmp(const char *a, const char *b, size_t n);
char *strchr(const char *s, int c);
char *strrchr(const char *s, int c);
char *strstr(const char *h, const char *n);
char *strcpy(char *d, const char *s);
char *strncpy(char *d, const char *s, size_t n);

/* numbers */
int atoi(const char *s);
double atof(const char *s);
double strtod(const char *s, char **end);
float strtof(const char *s, char **end);
long strtol(const char *s, char **end, int base);
unsigned long strtoul(const char *s, char **end, int base);
int abs(int x);
void qsort(void *base, size_t n, size_t sz, int (*cmp)(const void *, const void *));
char *getenv(const char *name);

/* formatted text */
int vsnprintf(char *buf, size_t n, const char *fmt, va_list ap);
int snprintf(char *buf, size_t n, const char *fmt, ...);
int sscanf(const char *s, const char *fmt, ...);

/* files: a small file system in memory, filled and read by the page */
typedef struct hm_file FILE;
#define SEEK_SET 0
#define SEEK_CUR 1
#define SEEK_END 2
#define EOF (-1)
FILE *fopen(const char *path, const char *mode);
int fclose(FILE *f);
size_t fread(void *p, size_t sz, size_t n, FILE *f);
size_t fwrite(const void *p, size_t sz, size_t n, FILE *f);
int fseek(FILE *f, long off, int whence);
long ftell(FILE *f);
int fputs(const char *s, FILE *f);
int fflush(FILE *f);
int ferror(FILE *f);
int fileno(FILE *f);
int rename(const char *a, const char *b);
int remove(const char *p);

/* unistd, sys/stat */
#define F_OK 0
int access(const char *p, int mode);
int unlink(const char *p);
int fsync(int fd);
typedef unsigned int mode_t;
typedef long off_t;
typedef int pid_t;
struct stat { long st_size; mode_t st_mode; };
int stat(const char *p, struct stat *st);
int mkdir(const char *p, mode_t m);

/* time */
typedef long long time_t;
struct timespec { time_t tv_sec; long tv_nsec; };
#define CLOCK_MONOTONIC 1
#define CLOCK_REALTIME 0
int clock_gettime(int clk, struct timespec *ts);
int nanosleep(const struct timespec *a, struct timespec *b);
time_t time(time_t *t);

/* errno */
extern int errno;

/* threads are not used in this build; the type stays for the struct */
typedef unsigned long pthread_t;

/* math */
#define M_PI 3.14159265358979323846
#define NAN (__builtin_nanf(""))
#define INFINITY (__builtin_inff())
#define isfinite(x) __builtin_isfinite(x)
#define isnan(x) __builtin_isnan(x)
#define isinf(x) __builtin_isinf(x)
double sin(double x); double cos(double x); double tan(double x);
double exp(double x); double exp2(double x); double log(double x); double log2(double x); double log10(double x);
double pow(double x, double y); double tanh(double x); double fmod(double x, double y); double atan(double x); double atan2(double y, double x);
float sinf(float x); float cosf(float x); float tanf(float x);
float expf(float x); float exp2f(float x); float logf(float x); float log2f(float x); float log10f(float x);
float powf(float x, float y); float tanhf(float x); float fmodf(float x, float y); float atanf(float x); float atan2f(float y, float x);
#define sqrt(x) __builtin_sqrt(x)
#define sqrtf(x) __builtin_sqrtf(x)
#define fabs(x) __builtin_fabs(x)
#define fabsf(x) __builtin_fabsf(x)
#define floor(x) __builtin_floor(x)
#define floorf(x) __builtin_floorf(x)
#define ceil(x) __builtin_ceil(x)
#define ceilf(x) __builtin_ceilf(x)
#define trunc(x) __builtin_trunc(x)
#define truncf(x) __builtin_truncf(x)
#define round(x) __builtin_round(x)
#define roundf(x) __builtin_roundf(x)
static inline double fmin(double a, double b) { return a != a ? b : b != b ? a : a < b ? a : b; }
static inline double fmax(double a, double b) { return a != a ? b : b != b ? a : a > b ? a : b; }
static inline float fminf(float a, float b) { return a != a ? b : b != b ? a : a < b ? a : b; }
static inline float fmaxf(float a, float b) { return a != a ? b : b != b ? a : a > b ? a : b; }
#define copysignf(a, b) __builtin_copysignf(a, b)
static inline long lrintf(float x) { return (long)__builtin_rintf(x); }
static inline long lrint(double x) { return (long)__builtin_rint(x); }
static inline long lroundf(float x) { return (long)__builtin_roundf(x); }
#endif
