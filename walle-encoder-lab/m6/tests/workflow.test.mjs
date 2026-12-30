import test from 'node:test';
import assert from 'node:assert/strict';
import {guidePresentation,workflowPresentation} from '../workflow-state.mjs?v=1';
import {exampleRows} from '../telemetry-state.mjs?v=2';
import {chartDomain,CHARTS} from '../telemetry-chart.mjs?v=2';

test('guided step cards preview only the selected test with independent measurement instructions',()=>{
    for(const [kind,count] of [['eight',8],['loop',8],['dead',1]]){
        const d=guidePresentation({selectedTest:kind,guide:{state:'idle'}});
        assert.equal(d.cards.length,count);assert.ok(d.cards.every(c=>c.state==='planned'));
        assert.match(d.source,/Plan only/);assert.equal(d.measurement.length,3);
    }
    const d=guidePresentation({selectedTest:'loop',guide:{state:'idle'}});
    assert.deepEqual(d.cards.map(c=>c.move),['C','R','C','R','C','R','C','R']);
    assert.match(d.measurement.join(' '),/20 mm/);
});
test('actual guide cards distinguish reached targets, pending and interruption without claiming acceptance',()=>{
    let g={state:'active',test:'eight',active:true,pending:true,completed:1,total:8,rows:[{reached:true}]};
    let d=guidePresentation({selectedTest:'eight',guide:g});
    assert.deepEqual(d.cards.slice(0,3).map(c=>c.state),['reached','current','planned']);
    assert.equal(d.cards[0].detail,'Encoder target reached');assert.match(d.cards[1].detail,/Awaiting terminal/);
    g={...g,state:'aborted',active:false,pending:false,rows:[{reached:true},{reached:false}]};
    d=guidePresentation({selectedTest:'eight',guide:g});
    assert.deepEqual(d.cards.slice(0,3).map(c=>c.state),['reached','interrupted','blocked']);
    const newPlan=guidePresentation({selectedTest:'dead',guide:g});
    assert.equal(newPlan.cards.length,1);assert.equal(newPlan.cards[0].state,'planned');
    assert.match(newPlan.caption,/Eight right turns.*interrupted/);
});
test('next action and busy state reflect verified controller, never treat offline examples as live',()=>{
    assert.match(workflowPresentation({link:'disconnected'}).next,/Connect Motion v4/);
    assert.match(workflowPresentation({link:'verified',mode:'readonly'}).next,/movement stays disabled/);
    assert.equal(workflowPresentation({link:'verified',mode:'motion',status:{action:'armed',canStart:true}}).busy,true);
    assert.match(workflowPresentation({link:'verified',mode:'motion',status:{action:'stopping'}}).next,/STOP requested/);
    const idle={link:'verified',mode:'motion',planned:{move:'R'},status:{action:'idle',canArm:true},workflow:{confirmed:false}};
    assert.match(workflowPresentation(idle).next,/Confirm/);
    assert.match(workflowPresentation({...idle,workflow:{confirmed:true}}).next,/Arm selected move/);
});
test('graph scales are symmetric for wheel motion and nonnegative for sensor ranges',()=>{
    const rows=exampleRows();
    for(const spec of CHARTS.wheels){const [lo,hi]=chartDomain(rows,spec);assert.equal(lo,-hi);}
    assert.equal(chartDomain(rows,CHARTS.sensors[0])[0],0);
    const [lo,hi]=chartDomain(rows,CHARTS.steering[0]);assert.ok(lo<=-90);assert.equal(hi,0);
});
