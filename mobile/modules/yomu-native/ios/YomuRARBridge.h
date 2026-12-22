#pragma once
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif
// Returns readable image count, or -1 with a human-readable error. A null
// destination lists headers; extraction never writes archive-selected links.
int YomuReadRAR(const char *archivePath, const char *password, const char *destination, char *error, size_t capacity);
#ifdef __cplusplus
}
#endif
