#pragma once
#include <driver/pulse_cnt.h>
// Same PCNT edge/level convention and overflow accumulation as M4.
constexpr uint8_t ENCODER[][2]={{34,35},{32,33}};
constexpr int PCNT_LIMIT=30000;
pcnt_unit_handle_t units[2]{};
bool initCounter(unsigned wheel) {
  pcnt_unit_config_t config{};
  config.high_limit = PCNT_LIMIT;
  config.low_limit = -PCNT_LIMIT;
  config.flags.accum_count = true;
  auto& unit = units[wheel];
  if (pcnt_new_unit(&config, &unit) != ESP_OK) return false;
  for (unsigned channel = 0; channel < 2; ++channel) {
    pcnt_chan_config_t pins{};
    pins.edge_gpio_num = ENCODER[wheel][channel];
    pins.level_gpio_num = ENCODER[wheel][1 - channel];
    pcnt_channel_handle_t handle;
    if (pcnt_new_channel(unit, &pins, &handle) != ESP_OK) return false;
    const auto rise = channel ? PCNT_CHANNEL_EDGE_ACTION_DECREASE : PCNT_CHANNEL_EDGE_ACTION_INCREASE;
    const auto fall = channel ? PCNT_CHANNEL_EDGE_ACTION_INCREASE : PCNT_CHANNEL_EDGE_ACTION_DECREASE;
    if (pcnt_channel_set_edge_action(handle, rise, fall) != ESP_OK ||
        pcnt_channel_set_level_action(handle, PCNT_CHANNEL_LEVEL_ACTION_INVERSE,
                                      PCNT_CHANNEL_LEVEL_ACTION_KEEP) != ESP_OK) return false;
  }
  return pcnt_unit_add_watch_point(unit, PCNT_LIMIT) == ESP_OK &&
         pcnt_unit_add_watch_point(unit, -PCNT_LIMIT) == ESP_OK &&
         pcnt_unit_enable(unit) == ESP_OK && pcnt_unit_clear_count(unit) == ESP_OK &&
         pcnt_unit_start(unit) == ESP_OK;
}

