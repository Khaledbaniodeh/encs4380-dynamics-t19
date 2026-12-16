#include <initializer_list>
#include <assert.h>
#include <string.h>
#include "../firmware/walle_encoder_lab/lab_core.h"

int main() {
  const uint8_t states[]{0, 1, 3, 2, 0};
  int accumulated = 0, raw = 0, irq = 0;
  // Model the ESP32 channel actions and signed high/low limit accumulation.
  // Silicon routing, ISR timing and overflow watch points require hardware.
  for (int direction : {1, -1}) {
    for (int i = 0; i < 72000; ++i) {
      const int a = direction > 0 ? i % 4 : 4 - i % 4;
      const uint8_t before = states[a], after = states[a + direction];
      const bool channelA = (before ^ after) == 1;
      const bool rising = after & (channelA ? 1 : 2);
      const bool levelHigh = after & (channelA ? 2 : 1);
      raw += (rising == channelA ? 1 : -1) * (levelHigh ? -1 : 1);
      if (raw == 30000 || raw == -30000) { accumulated += raw; raw = 0; }
      irq += quadratureStep(before, after);
      assert(accumulated + raw == irq);
    }
    assert(irq == (direction > 0 ? 72000 : 0));
  }
  assert(quadratureStep(0,3) == 2);
  assert(quadratureStep(2,2) == 0);
  assert(expired(4, UINT32_MAX-5, 10));
  assert(!motionFault(749,0,0,8000,true,false,0,0));
  assert(!strcmp(motionFault(750,0,0,8000,true,true,500,500),"heartbeat"));
  assert(!strcmp(motionFault(1200,1000,0,8000,true,true,100,0),"no-motion"));
  assert(!strcmp(motionFault(8000,7900,0,8000,true,false,7900,0),"elapsed"));
  assert(!motionFault(1250,1100,0,8000,true,false,1100,0));
  long result;
  assert(integerToken("-127",-127,127,result) && result == -127);
  for (auto invalid : {"2a","-","+1"," 1","128","999999999999999999999999999999"}) {
    assert(!integerToken(invalid,-127,127,result));
  }
}
