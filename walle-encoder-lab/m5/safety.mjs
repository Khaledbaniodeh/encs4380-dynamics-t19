// Session-only state. Never serialize this to localStorage.
export const SENSOR_MAP=Object.freeze({L:{name:'Left',gpio:23,address:'0x30'},F:{name:'Front',gpio:14,address:'0x32'},R:{name:'Right',gpio:13,address:'0x34'}});
export const MAPPING='L23-F14-R13';
export class SafetySession {
 constructor(){this.source='disconnected';this.setup='';this.confirmed=false;this.reason='Connect hardware and choose physical setup.';}
 connection(source){this.source=source;this.setup='';this.reset('New connection or mode; confirm physical setup.');}
 setSetup(setup){if(setup!==this.setup){this.setup=setup;this.reset('Physical setup changed; confirm again.');}}
 reset(reason){this.confirmed=false;this.reason=reason;}
 confirm(checked,fresh){if(!checked){this.reset('Confirmation revoked.');return;}if(this.source==='hardware'&&['lifted','floor'].includes(this.setup)&&fresh){this.confirmed=true;this.reason='Confirmed for this connection and setup.';}else this.reset('Select setup and wait for fresh hardware telemetry.');}
 permits(setup,fresh){return this.source==='simulation'||(this.source==='hardware'&&this.confirmed&&this.setup===setup&&fresh);}
 stopped(reason){if(!['target','manual-complete'].includes(reason))this.reset('Run stopped: '+reason+'. Inspect and confirm again.');}
}
export function validPair(f,previous,age){return f.readyL===1&&f.readyR===1&&f.left>0&&f.right>0&&f.ageL<=age&&f.ageR<=age&&f.countL>0&&f.countR>0&&f.countL!==previous?.countL&&f.countR!==previous?.countR;}
