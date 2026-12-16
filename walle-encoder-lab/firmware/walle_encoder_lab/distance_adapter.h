#pragma once
#include <stdint.h>

// Team-owned M4 routine. Enable after supplying and testing your implementation.
// Called about every 10 ms with forward-normalized signed x4 counts.
struct DistanceInput {
  int32_t left, right, targetLeft, targetRight;
  uint8_t cruise, approach;
  uint32_t elapsedMs;
};
struct DistanceOutput {
  uint8_t left, right;  // forward duty bytes, each <= cruise
  bool complete;       // indicate encoder-based stop and return zero duties
};
#define WALLE_TEAM_DISTANCE_ENABLED 0
#if WALLE_TEAM_DISTANCE_ENABLED
DistanceOutput teamDistanceStep(const DistanceInput& input);
#endif
