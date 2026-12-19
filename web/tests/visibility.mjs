import test from "node:test";
import assert from "node:assert/strict";
import { departure } from "../lib/visibility.ts";

test("each visible-to-hidden transition counts exactly once", () => {
  const session={hidden:false,generation:1,recovering:false};
  for(let i=0;i<4;i++) {
    assert.equal(departure(session,true,true,true),true);
    assert.equal(departure(session,true,true,true),false);
    assert.equal(departure(session,false,true,true),false);
  }
});

test("joining, offline, disconnected agent and recovery transitions are excluded",()=>{
  for(const [generation,recovering,online,agent] of [
    [undefined,false,true,true],[1,false,false,true],[1,false,true,false],[1,true,true,true],
  ]){
    const session={generation,recovering,hidden:false};
    assert.equal(departure(session,true,online,agent),false);
    session.generation=2;
    session.recovering=false;
    assert.equal(departure(session,true,true,true),false);
    assert.equal(departure(session,false,true,true),false);
    assert.equal(departure(session,true,true,true),true);
  }
});
