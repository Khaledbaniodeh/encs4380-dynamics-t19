// Labels and one-line help for each configuration field. Keys and order sent to the ESP32 stay in model.mjs.
export const groups=[['test','This test'],['speed','Speed'],['steer','Steering'],['walls','Walls'],['safety','Safety stops'],['robot','Robot']];
const f=(group,label,unit,help)=>({group,label,unit,help});
export const info={
 target:f('','Distance','mm','How far to drive from the start line.'),
 pwm:f('speed','Base PWM','0–180','Power for both wheels when there is no speed profile. Higher is faster.'),
 startPWM:f('speed','Starting PWM','0–180','Power at the start and end of a speed profile. Must be enough to move the robot.'),
 cruise:f('speed','Cruise PWM','0–180','Power in the middle of a speed profile.'),
 maxPWM:f('speed','Maximum PWM','0–180','No wheel ever gets more than this.'),
 accel:f('speed','Speed up over','mm','Distance used to go from Starting to Cruise PWM.'),
 decel:f('speed','Slow down over','mm','Distance used to go from Cruise back to Starting PWM.'),
 comp:f('speed','Early stop','mm','Cuts power this much before the target, to cancel rolling after the stop.'),
 kp:f('steer','Kp','PWM/mm','Reacts to the wheel mismatch now. Too low drifts, too high swings.'),
 ki:f('steer','Ki','PWM/mm·s','Removes a mismatch that stays. Too high makes slow swings.'),
 maxCorrection:f('steer','Steering limit','PWM','The most the controller may add to one wheel and take from the other.'),
 integralLimit:f('steer','Integral limit','mm·s','Stops the I part from building up when the robot is stuck.'),
 refL:f('walls','Left reference','mm','Left reading when the robot is centred. Calibration fills it.'),
 refR:f('walls','Right reference','mm','Right reading when the robot is centred. Calibration fills it.'),
 wallGain:f('walls','Wall gain','mm/mm','How strongly being off centre changes the steering goal.'),
 wallMax:f('walls','Wall steering limit','mm','The largest steering goal the walls may ask for.'),
 wallThreshold:f('walls','Wall seen below','mm','A side reading above this counts as an opening.'),
 hysteresis:f('walls','Wall margin','mm','Extra distance before a wall counts as gone, to avoid flicker.'),
 filter:f('walls','Smoothing','0–1','1 uses each reading as it is. Smaller is smoother but slower.'),
 frontStop:f('safety','Front stop','mm','Stops when something is this close ahead. 0 turns it off.'),
 timeout:f('safety','Time limit','ms','Stops the run after this long, whatever happens.'),
 age:f('safety','Oldest reading','ms','Sensor readings older than this are ignored.'),
 ticksL:f('robot','Left ticks','per mm','Encoder counts for 1 mm on the left. Comes from M4.'),
 ticksR:f('robot','Right ticks','per mm','Encoder counts for 1 mm on the right. Comes from M4.'),
 signL:f('robot','Left sign','1 or −1','Flip it if the left wheel counts backwards when it rolls forward.'),
 signR:f('robot','Right sign','1 or −1','Flip it if the right wheel counts backwards when it rolls forward.'),
 track:f('robot','Track width','mm','Distance between the middles of the two wheels.'),
 diameter:f('robot','Wheel diameter','mm','Used to show wheel speed in rpm.'),
 minL:f('robot','Left minimum','PWM','Steering never takes the left wheel below this.'),
 minR:f('robot','Right minimum','PWM','Steering never takes the right wheel below this.'),
 corridor:f('robot','Corridor width','mm','From wall face to wall face. The course maze is about 168: posts are 182 apart and walls are 12 thick. 168 leaves 29 mm on each side of the robot, 180 leaves 35. Used for the drawing and the contact warning.')
};
// The few values that matter for each stage, shown first.
export const essentials={1:['ticksL','ticksR','signL','signR','refL','refR'],2:['pwm','maxPWM','timeout','frontStop'],3:['pwm','kp','maxCorrection','timeout'],4:['pwm','kp','ki','maxCorrection','integralLimit'],6:['pwm','kp','ki','wallGain','wallMax','wallThreshold'],7:['startPWM','cruise','accel','decel','comp','kp','ki'],8:['cruise','accel','decel','comp','kp','ki','wallGain']};
