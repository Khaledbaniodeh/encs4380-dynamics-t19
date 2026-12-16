// Test harness only. Never loaded by the laboratory page.
(() => {
  window.syntheticCommands = [];
  let portController, ticker, started, moves, counts, generation, pwm, heartbeat;
  const bytes = new TextEncoder();
  function send(line) { portController?.enqueue(bytes.encode(line + '\n')); }
  function halt(reason) {
    if (!moves) return;
    clearTimeout(moves.timeout);
    send(`R,${moves.id},${reason},${Date.now()-moves.start},${counts[0]-moves.initial[0]},${counts[1]-moves.initial[1]},${counts[0]-moves.initial[0]},${counts[1]-moves.initial[1]}`);
    moves = null;
    pwm = [0, 0];
  }
  const serial = {
    walleSynthetic: true,
    async requestPort() {
      return {
        async open() {
          started = Date.now();
          counts = [0,0];
          pwm = [0,0];
          generation = 0;
          this.readable = new ReadableStream({ start(controller) { portController = controller; }, cancel() { portController = null; } });
          this.writable = new WritableStream({ write(data) {
            const line = new TextDecoder().decode(data).trim();
            window.syntheticCommands.push(line);
            const [command,id,...args] = line.split(' ');
            const numbers = args.map(Number);
            if (command === 'HELLO') send(`H,${id},WALLE,1,1,0`);
            else if (command === 'PING') heartbeat = Date.now();
            else if (command === 'CAP' || command === 'DRIVECAP') {
              send(`A,${id},${command},0,0`);
              const [mask, ms] = numbers.slice(-2);
              const states = [1,3,2,0,1,3,2,0,1,3,2,0];
              send(`W,${id},${mask},0,${ms*1000}`);
              states.forEach((state,i) => send(`E,${(i+1)*200},${mask === 2 ? state<<2 : state}`));
              send(`Z,${id},${states.length},3`);
            } else if (command === 'STOP' || command === 'CAPSTOP') {
              halt('user-stop');
              send(`A,${id},${command},0,0`);
            } else if (command === 'RESET') {
              counts = [0,0];
              generation++;
              send(`A,${id},RESET,0,0`);
            } else if (command === 'ARM') {
              heartbeat = Date.now();
              send(`A,${id},ARM,0,0`);
            } else if (command === 'RUN') {
              pwm = numbers.slice(0,2);
              send(`A,${id},RUN,${pwm.join(',')}`);
              moves = { id, start: Date.now(), initial: [...counts], directions:numbers.slice(3), timeout: setTimeout(() => halt('elapsed'), numbers[2]) };
            }
          } });
          ticker = setInterval(() => {
            if (moves && Date.now()-heartbeat >= 750) halt('heartbeat');
            if (moves) counts = counts.map((value,i) => value + Math.floor(pwm[i]/4)*moves.directions[i]);
            send(`T,${Date.now()-started},${generation},${counts[0]},${counts[1]},${counts[0]},${counts[1]},0,0,${pwm.join(',')},1240`);
          }, 100);
        },
        async close() { clearInterval(ticker); halt('user-stop'); }
      };
    }
  };
  Object.defineProperty(navigator,'serial',{value:serial,configurable:true});
  window.syntheticRotate = (left,right) => { counts[0]+=left; counts[1]+=right; };
  window.syntheticDisconnect = () => { clearInterval(ticker); portController?.close(); portController = null; };
})();
