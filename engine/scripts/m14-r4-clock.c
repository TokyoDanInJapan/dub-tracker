// Diagnostic clocks only; never linked into the engine or gate binary.
#define _GNU_SOURCE
#include <node/node_api.h>
#include <sys/resource.h>
#include <time.h>
static napi_value snapshot(napi_env env, napi_callback_info info) {
    napi_value arg, buffer, result;
    size_t argc = 1, length, offset;
    void *data;
    napi_typedarray_type type;
    napi_get_cb_info(env, info, &argc, &arg, 0, 0);
    if (argc != 1 || napi_get_typedarray_info(env, arg, &type, &length, &data, &buffer, &offset) != napi_ok || type != napi_float64_array || length < 4) {
        napi_throw_type_error(env, 0, "snapshot needs Float64Array(4)");
        return 0;
    }
    struct timespec t;
    struct rusage usage;
    getrusage(RUSAGE_THREAD, &usage);
    clock_gettime(CLOCK_THREAD_CPUTIME_ID, &t);
    double *out = data;
    out[0] = t.tv_sec * 1e6 + t.tv_nsec / 1e3;
    out[1] = usage.ru_nvcsw;
    out[2] = usage.ru_nivcsw;
    out[3] = usage.ru_minflt;
    napi_get_undefined(env, &result);
    return result;
}
static napi_value init(napi_env env, napi_value exports) {
    napi_value fn;
    napi_create_function(env, "snapshot", NAPI_AUTO_LENGTH, snapshot, 0, &fn);
    napi_set_named_property(env, exports, "snapshot", fn);
    return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, init)
