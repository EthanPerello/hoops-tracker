import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from './src/index.js';
import {scoreNFL} from './src/nfl.js';

test('NFL scoring uses league weights, not NBA or standard preset',()=>{
  assert.equal(scoreNFL({rush_yd:60,rec:3,rec_yd:20,rush_td:1},{rush_yd:.1,rec:1,rec_yd:.1,rush_td:6},['RB']).points,17);
  assert.equal(scoreNFL({pts_allow:14,sack:2},{pts_allow_14_20:1,sack:1},['DEF']).points,3);
  assert.deepEqual(scoreNFL({rec:1},{rec:1,custom_bonus:2},['WR']).unsupported,['custom_bonus']);
});
test('football tools join NFL IDs, IR/taxi, actual and projected stats, market, and week',async()=>{
  const original=globalThis.fetch;
  const id='1312932672368033792',base='/v1/league/'+id;
  const lg={league_id:id,sport:'nfl',name:'Football',season:'2026',status:'in_season',total_rosters:12,roster_positions:['QB','RB','BN','BN'],scoring_settings:{rec:1,rush_yd:.1,rec_yd:.1},settings:{leg:15,playoff_week_start:15}};
  const catalog={'1945':{full_name:'Football Player',position:'RB',team:'NYJ',active:true},'2':{full_name:'Free Agent',position:'RB',team:'KC',active:true},'3':{full_name:'Taxi Player',position:'WR',team:'KC',active:true}};
  const market=[{player:{sleeperId:'1945',position:'RB'},value:100,overallRank:1,positionRank:1},{player:{sleeperId:'2',position:'RB'},value:80,overallRank:2,positionRank:2}];
  globalThis.fetch=async input=>{
    const u=new URL(input);let body;
    if(u.pathname===base)body=lg;
    else if(u.pathname===base+'/rosters')body=[{roster_id:1,owner_id:'u',players:['1945'],taxi:['3'],starters:['1945'],settings:{wins:10}}];
    else if(u.pathname===base+'/users')body=[{user_id:'u',display_name:'manager'}];
    else if(u.pathname==='/v1/players/nfl')body=catalog;
    else if(u.pathname==='/v1/state/nfl')body={season:'2026',season_type:'regular',week:15};
    else if(u.pathname==='/values/current')body=market;
    else if(u.pathname.includes('/trending/'))body=[{player_id:'2',count:20}];
    else if(u.pathname.includes('/stats/nfl/'))body=[{player_id:'2',stats:{rush_yd:40,rec:2}}];
    else if(u.pathname.includes('/projections/nfl/'))body=[{player_id:'2',stats:{rush_yd:60,rec:3},opponent:'NYJ'}];
    else if(u.pathname===base+'/transactions/15')body=[{transaction_id:'x',type:'free_agent',status:'complete',adds:{'1945':1},roster_ids:[1]}];
    else if(u.pathname===base+'/matchups/15')body=[{roster_id:1,matchup_id:1,starters:['1945'],players:['1945'],players_points:{'1945':6},points:6}];
    else throw Error('Unexpected URL '+u);
    return new Response(JSON.stringify(body));
  };
  try{
    const rpc=async(name,args)=>{const req=new Request('https://example.test/mcp',{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})});
      const r=(await (await worker.fetch(req,{})).json()).result;assert.equal(r.isError,false,r.content[0].text);return JSON.parse(r.content[0].text);};
    const league=await rpc('get_league',{league_id:id});
    assert.equal(league.sport,'nfl');assert.equal(league.teams[0].players[0].name,'Football Player');
    assert.equal(league.teams[0].open_roster_spots,3);assert.equal(league.best_available[0].name,'Free Agent');
    const p=await rpc('get_player',{sport:'nfl',name_or_id:'Free Agent'});
    assert.equal(p.fppg,6);assert.equal(p.trade_value,80);assert.equal(p.playoff_projection.points,27);
    const list=await rpc('get_rankings',{sport:'nfl',type:'dynasty',available_only:true});
    assert.deepEqual(list.players.map(x=>x.name),['Free Agent']);
    const search=await rpc('search_players',{sport:'nfl',available_only:true,position:'RB'});
    assert.equal(search.players[0].trending['24'].adds,20);
    const moves=await rpc('get_transactions',{league_id:id,week:15});assert.equal(moves.transactions[0].adds[0].name,'Football Player');
    const matchup=await rpc('get_matchup',{league_id:id});assert.equal(matchup.week,15);assert.equal(matchup.matchups[0].starters[0].nfl_team,'NYJ');assert.equal(matchup.matchups[0].starters[0].fantasy_points,6);
  }finally{globalThis.fetch=original;}
});
