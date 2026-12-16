#pragma once
#include <stdint.h>
#include <stdlib.h>
#include <errno.h>

// State bits: A=1 and B=2. Positive: 00 -> 01 -> 11 -> 10 -> 00 (A leads).
inline __attribute__((always_inline)) int8_t quadratureStep(uint8_t before, uint8_t after) {
  const uint8_t changed = before ^ after;
  if (changed == 0 || changed == 3) return changed ? 2 : 0;
  const bool different = bool(after & 1) != bool(after & 2);
  return (different == (changed == 1)) ? 1 : -1;
}
inline bool expired(uint32_t now, uint32_t then, uint32_t duration) {
  return uint32_t(now - then) >= duration;
}
inline const char* motionFault(uint32_t now, uint32_t heartbeat, uint32_t start, uint32_t limit,
                               bool demandL, bool demandR, uint32_t progressL, uint32_t progressR) {
  if (expired(now, heartbeat, 750)) return "heartbeat";
  if (expired(now, start, limit)) return "elapsed";
  if ((demandL && expired(now, progressL, 1200)) ||
      (demandR && expired(now, progressR, 1200))) return "no-motion";
  return nullptr;
}
inline bool integerToken(const char* token, long low, long high, long& result) {
  if (!token || !*token) return false;
  const char* digit = token + (*token == '-');
  if (!*digit) return false;
  for (; *digit; ++digit) if (*digit < '0' || *digit > '9') return false;
  char* end;
  errno = 0;
  long parsed = strtol(token, &end, 10);
  if (errno || *end || parsed < low || parsed > high) return false;
  result = parsed;
  return true;
}
