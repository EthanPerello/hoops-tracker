// NFL data provider, separate from NBA IDs and scoring.
const DEFAULT_ID = '1312932672368033792';
const POS = ['QB','RB','WR','TE','K','DEF'];
const BASE = 'https://api.sleeper.app/v1';
const STATS = 'https://api.sleeper.app';
const FC = 'https://api.fantasycalc.com/values/current';
const fold = s => String(s ?? '').normalize('NFKD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[.'’]/g,'');
const num = x => x != null && x !== '' && Number.isFinite(Number(x)) ? Number(x) : null;
const round = x => Math.round(x*100)/100;
const avg = a => a.length ? round(a.reduce((s,x)=>s+x,0)/a.length) : null;
const limit = (x,d=50) => Math.max(1,Math.min(200,parseInt(x,10)||d));
export const nflId = (env,a={}) => String(a.league_id || env.DEFAULT_NFL_LEAGUE_ID || DEFAULT_ID).match(/\d{6,}/)?.[0];
export const isNFL = lg => lg?.sport === 'nfl' || (!lg?.sport && lg?.roster_positions?.includes('QB'));
const name = (p,id) => p?.full_name || [p?.first_name,p?.last_name].filter(Boolean).join(' ') || (p?.position==='DEF' ? p.team : null) || (/^[A-Z]{2,3}$/.test(id) ? id+' DEF' : null);
export async function nflCatalog(env,get) {
  const raw=await get((env.SLEEPER_URL||BASE)+'/players/nfl',86400);
  if (!raw || Array.isArray(raw) || typeof raw!=='object' || !Object.keys(raw).length) throw Error('NFL catalog missing or invalid');
  return Object.fromEntries(Object.entries(raw).map(([id,p])=>[id,{id,sleeper_id:id,name:name(p,id),team:p.team||null,
    positions:p.fantasy_positions?.length?p.fantasy_positions:[p.position].filter(Boolean),age:p.age??null,
    active:p.active??null, status:p.status??null, injury:p.injury_status||null, injury_details:{status:p.injury_status||null,body_part:p.injury_body_part??null,notes:p.injury_notes??null,start_date:p.injury_start_date??null},depth_chart_position:p.depth_chart_position??null,depth_chart_order:p.depth_chart_order??null}]));
}
const defaultScoring={pass_yd:.04,pass_td:4,pass_int:-1,rush_yd:.1,rush_td:6,rec:1,rec_yd:.1,rec_td:6,fum_lost:-2,pass_2pt:2,rush_2pt:2,rec_2pt:2};
const offensiveKeys=new Set([...Object.keys(defaultScoring),'fum','pass_att','pass_cmp','pass_inc','rush_att','rec_tgt','pass_sack','fum_rec_td','bonus_pass_yd_300','bonus_pass_yd_400','bonus_rush_yd_100','bonus_rush_yd_200','bonus_rec_yd_100','bonus_rec_yd_200']);
const kickKeys=new Set(['fgm','fgm_0_19','fgm_20_29','fgm_30_39','fgm_40_49','fgm_50_59','fgm_60p','fgmiss','xpm','xpmiss','fgm_yds']);
const defKeys=new Set(['sack','int','ff','fum_rec','def_td','safe','blk_kick','def_st_td','def_st_ff','def_st_fum_rec','pts_allow_0','pts_allow_1_6','pts_allow_7_13','pts_allow_14_20','pts_allow_21_27','pts_allow_28_34','pts_allow_35p','yds_allow_0_100','yds_allow_100_199','yds_allow_200_299','yds_allow_300_349','yds_allow_350_399','yds_allow_400_449','yds_allow_450_499','yds_allow_500_549','yds_allow_550p']);
const commonKeys=new Set(['st_td','st_ff','st_fum_rec']);
const derived = (k,s) => {
  if (k.startsWith('pts_allow_') && num(s.pts_allow)!=null) {
    const n=Number(s.pts_allow), band=k.slice(10), [lo,hi]=band.split('_').map(Number);
    if (band==='0') return +(n===0); if (band==='35p') return +(n>=35);
    if(Number.isFinite(lo)&&Number.isFinite(hi))return +(n>=lo&&n<=hi);
  }
  return null;
};
export function scoreNFL(s,scoring,positions) {
  if (!s || typeof s!=='object' || !Object.keys(s).length) return {points:null,unsupported:[]};
  const pos=positions||[], keys=pos.includes('DEF')?defKeys:pos.includes('K')?kickKeys:offensiveKeys;
  let total=0, seen=0; const unsupported=[];
  for (const [k,w] of Object.entries(scoring||defaultScoring)) {
    if (!num(w)) continue;
    const v=num(s[k])??derived(k,s);
    if(v!=null){total+=v*Number(w);seen++;}
    else if(!keys.has(k)&&!commonKeys.has(k)&&!offensiveKeys.has(k)&&!kickKeys.has(k)&&!defKeys.has(k))unsupported.push(k);
  }
  // Missing components of standard sparse stat lines are zero; don't assume unknown custom scoring keys.
  return {points:seen?round(total):null,unsupported};
}
function lines(raw){
  if(Array.isArray(raw))return raw.map(x=>[String(x.player_id??x.player?.player_id??''),x.stats??{} ,x]);
  if(raw && typeof raw==='object')return Object.entries(raw).map(([id,x])=>[id,x.stats??x,x]);
  throw Error('Invalid provider response');
}
function gamePlayed(s,x) {
  if(num(s.gp)!=null)return Number(s.gp)>0;
  if(num(s.games_played)!=null)return Number(s.games_played)>0;
  return Object.entries(s).some(([k,v])=>num(v)!=null && Number(v)!==0 && !['week','season','player_id','date','game_id'].includes(k));
}
function format(lg){
  const slots=lg.roster_positions||[];
  const qbs=slots.filter(x=>x==='QB'||x==='SUPER_FLEX'||x==='SUPERFLEX').length;
  return {numQbs:Math.min(2,Math.max(1,qbs)),numTeams:lg.total_rosters||12,ppr:lg.scoring_settings?.rec??1};
}
export async function nflContext(env,get,{league_id,metrics=true}={}){
  const id=nflId(env,{league_id});if(!id)throw Error('Invalid NFL league ID');
  const base=(env.SLEEPER_URL||BASE)+'/league/'+id;
  const [lg,rosters,users,catalog]=await Promise.all([get(base,60),get(base+'/rosters',60),get(base+'/users',60),nflCatalog(env,get)]);
  if(!isNFL(lg))throw Error('Selected league is not NFL');
  const umap=Object.fromEntries(users.map(u=>[u.user_id,u]));
  const owned=new Map();
  const teams=rosters.map(r=>{
    const u=umap[r.owner_id]||{}, st=r.settings||{};
    const t={roster_id:r.roster_id,team_name:u.metadata?.team_name||u.display_name||'Team '+r.roster_id,owner:u.display_name??null,
      record:{wins:st.wins??0,losses:st.losses??0,ties:st.ties??0},points_for:round((st.fpts??0)+(st.fpts_decimal??0)/100),
      players:[]};
    for(const pid of new Set([...(r.players||[]),...(r.reserve||[]),...(r.taxi||[]),...(r.starters||[])])){
      if(!pid||pid==='0')continue;
      const slot=(r.starters||[]).includes(pid)?'starter':(r.reserve||[]).includes(pid)?'injured_reserve':(r.taxi||[]).includes(pid)?'taxi':'bench';
      const p=catalog[pid]||{id:pid,sleeper_id:pid,name:name(null,pid),positions:[]};
      owned.set(pid,t.team_name); t.players.push({...p,slot});
    }
    const capacity=(lg.roster_positions||[]).length;
    t.open_roster_spots=Math.max(0,capacity-t.players.filter(p=>!['injured_reserve','taxi'].includes(p.slot)).length);
    return t;
  });
  const sources={catalog:{source:'Sleeper NFL players',status:'ok'},ownership:{source:'Sleeper live rosters (includes IR and taxi)',status:'ok'}};
  const out={configured:true,live:true,sport:'nfl',league_id:id,name:lg.name,season:lg.season,status:lg.status,roster_positions:lg.roster_positions,
    scoring_settings_raw:lg.scoring_settings||defaultScoring,current_week_hint:lg.settings?.leg??null,playoff_start_week:lg.settings?.playoff_week_start??null,teams};
  const rows=Object.values(catalog).filter(p=>p.name&&p.positions.some(x=>POS.includes(x))&&(p.active!==false||owned.has(p.id)||p.team||p.injury));
  const byId=new Map(rows.map(p=>[p.id,{...p,fantasy_team:owned.get(p.id)??null,available:!owned.has(p.id),dynasty_rank:null,ros_rank:null,trade_value:null,redraft_trade_value:null,fppg:null,last5_fppg:null,gp:null,game_logs:[],weekly_projections:[],trending:{}}]));
  if(metrics){
    const safe=async(key,url,ttl)=>{
      try {const data=await get(url,ttl);if(data==null)throw Error('Empty response'); sources[key]={status:'ok',url};return data;}
      catch(e){sources[key]={status:'unavailable',url,error:String(e.message||e)};return null;}
    };
    const state=await safe('state',(env.SLEEPER_URL||BASE)+'/state/nfl',60);
    const stateMatches=String(state?.league_season??state?.season)===String(lg.season);
    const week=Number((stateMatches?state?.week:null)??lg.settings?.leg);
    const validWeek=Number.isInteger(week)&&week>=1&&week<=18;
    out.current_week_hint=validWeek?week:out.current_week_hint;
    const fmt=format(lg);
    const params=new URLSearchParams({numQbs:String(fmt.numQbs),numTeams:String(fmt.numTeams),ppr:String(fmt.ppr)});
    const market=async(dyn)=>{
      const key=dyn?'dynasty':'redraft';
      const data=await safe(key,FC+'?isDynasty='+dyn+'&'+params,3600);
      if(!Array.isArray(data)||!data.length){if(data!==null)sources[key].status='invalid_or_empty';return;}
      const ranks=[...data].sort((a,b)=>(num(b.value)??-1)-(num(a.value)??-1));
      const picks=[];let matched=0,overall=0;const positionCounts={};
      for(const x of ranks){
        const p=byId.get(String(x.player?.sleeperId??'')); if(!p){if(dyn&&x.player?.position==='PICK')picks.push({name:x.player.name,value:num(x.value)});continue;}
        if(num(x.value)==null)continue;matched++;overall++;
        const pos=x.player?.position||p.positions[0];positionCounts[pos]=(positionCounts[pos]||0)+1;
        if(dyn){p.trade_value=num(x.value);p.dynasty_rank=num(x.overallRank)??overall;p.dynasty_position_rank=num(x.positionRank)??positionCounts[pos];}
        else {p.redraft_trade_value=num(x.value);p.redraft_market_rank=num(x.overallRank)??overall;p.redraft_position_rank=num(x.positionRank)??positionCounts[pos];}
      }
      sources[key].matched=matched;if(!matched)sources[key].status='no_id_matches';if(dyn)out.draft_pick_values=picks;
    };
    const trend=async(h,dir)=>{
      const key='trend_'+h+'_'+dir;
      const data=await safe(key,(env.SLEEPER_URL||BASE)+'/players/nfl/trending/'+dir+'?lookback_hours='+h+'&limit=100',300);
      if(!Array.isArray(data)){if(data!==null)sources[key].status='invalid';return;}
      for(const x of data){const p=byId.get(String(x.player_id));if(p){p.trending[h]??={};p.trending[h][dir==='add'?'adds':'drops']=num(x.count);}}
    };
    const feed=async(w,kind)=>{
      const key=kind+'_'+w;
      const q=new URLSearchParams({season_type:'regular'});for(const pos of POS)q.append('position[]',pos);
      const url=(env.NFL_STATS_URL||STATS)+'/'+kind+'/nfl/'+lg.season+'/'+w+'?'+q;
      const data=await safe(key,url,kind==='stats'?1800:900);if(data===null)return;
      let batch;try{batch=lines(data);}catch(e){sources[key].status='invalid';return;}
      let matched=0;
      for(const [pid,s,x] of batch){const p=byId.get(pid);if(!p||!Object.keys(s).length)continue;
        if(kind==='stats'&&!gamePlayed(s,x))continue;
        const score=scoreNFL(s,out.scoring_settings_raw,p.positions);
        if(score.points==null)continue;matched++;
        const item={week:w,points:score.points,partial_scoring:!!score.unsupported.length,unsupported_scoring:score.unsupported,
          opponent:x.opponent??null,team:x.team??p.team,stats:Object.fromEntries(Object.entries(s).filter(([k,v])=>num(v)!=null&&Number(v)!==0))};
        (kind==='stats'?p.game_logs:p.weekly_projections).push(item);
      }
      sources[key].matched=matched;if(!matched)sources[key].status='empty_or_unscorable';
    };
    // Bound concurrent requests and avoid exceeding Worker subrequest limits.
    const jobs=[()=>market(true),()=>market(false),...[24,168].flatMap(h=>['add','drop'].map(d=>()=>trend(h,d)))];
    if(validWeek&&stateMatches&&state?.season_type==='regular'){
      for(let w=1;w<=week;w++)jobs.push(()=>feed(w,'stats'));
      for(let w=week;w<=18;w++)jobs.push(()=>feed(w,'projections'));
    }else sources.weekly_data={status:'unavailable',reason:'No verified regular-season current week for this league'};
    for(let i=0;i<jobs.length;i+=5)await Promise.all(jobs.slice(i,i+5).map(f=>f()));
    const start=out.playoff_start_week||15;
    const playoffWeeks=Array.from({length:Math.max(0,Math.min(17,start+2)-start+1)},(_,i)=>start+i);
    out.playoff_weeks=playoffWeeks;
    const rosWeeks=validWeek?Array.from({length:Math.max(0,17-week+1)},(_,i)=>week+i):[];
    for(const p of byId.values()){
      p.game_logs.sort((a,b)=>b.week-a.week);p.weekly_projections.sort((a,b)=>a.week-b.week);
      const actual=p.game_logs.filter(x=>!x.partial_scoring);p.gp=actual.length||null;p.fppg=avg(actual.map(x=>x.points));p.last5_fppg=avg(actual.slice(0,5).map(x=>x.points));
      const projs=p.weekly_projections.filter(x=>!x.partial_scoring);
      const summarize=weeks=>{const found=projs.filter(x=>weeks.includes(x.week));return {weeks,covered_weeks:found.map(x=>x.week),points:found.length?round(found.reduce((s,x)=>s+x.points,0)):null,ppg:avg(found.map(x=>x.points))};};
      p.ros_projection=summarize(rosWeeks);p.playoff_projection=summarize(playoffWeeks);
    }
    const ranked=[...byId.values()].filter(p=>p.ros_projection?.points!=null&&p.ros_projection.covered_weeks.length===rosWeeks.length).sort((a,b)=>b.ros_projection.points-a.ros_projection.points);
    const counts={};ranked.forEach((p,i)=>{p.ros_rank=i+1;const pos=p.positions[0];p.ros_position_rank=counts[pos]=(counts[pos]||0)+1;});
    sources.ros={status:ranked.length?'ok':'unavailable',method:'Sleeper projected total points, complete week coverage only, through Week 17; redraft market ranks shown separately',ranked:ranked.length};
    out.market_format=fmt;
  }
  const compact=p=>{const {game_logs,weekly_projections,...rest}=p;return {...rest,weekly_projections:weekly_projections?.filter(x=>x.week<=17).map(({stats,...x})=>x)||[]};};
  out.sources=sources;out.freshness={retrieved_at:new Date().toISOString(),note:'Provider requests cached; no synthetic projections or roster percentages.'};
  if(metrics) for(const t of teams)t.players=t.players.map(p=>({...compact(byId.get(p.id)||p),slot:p.slot}));
  const sort=(a,b)=>(a.ros_rank??99999)-(b.ros_rank??99999)||(a.redraft_market_rank??99999)-(b.redraft_market_rank??99999)||(a.dynasty_rank??99999)-(b.dynasty_rank??99999);
  out.best_available=metrics?[...byId.values()].filter(p=>p.available&&(p.ros_rank!=null||p.redraft_market_rank!=null||p.dynasty_rank!=null)).sort(sort).slice(0,60).map(compact):[];
  out.note='NFL IDs and actual league scoring; projections from Sleeper provider, trade values from FantasyCalc. Redraft market ranks are not expert ROS ranks. Missing source data is not zero.';
  return {league:out,byId,compact};
}
export async function nflQuery(a,env,get,mode){
  const {league,byId,compact}=await nflContext(env,get,a);
  if(mode==='overview')return {...league,teams:league.teams.map(({players,...t})=>t),best_available:undefined};
  if(mode==='player'){
    const q=fold(a.name_or_id).trim();
    const rows=[...byId.values()];const exact=rows.find(p=>p.id===String(a.name_or_id)||fold(p.name)===q);
    const matches=rows.filter(p=>q&&fold(p.name).includes(q));
    const p=exact||(matches.length===1?matches[0]:null);
    if(!p)return {error:'No single NFL player match',did_you_mean:matches.slice(0,10).map(x=>x.name)};
    const n=parseInt(a.games??10,10);return {...p,game_logs:n>0?p.game_logs.slice(0,n):p.game_logs,sources:league.sources,market_format:league.market_format};
  }
  let rows=[...byId.values()];
  if(a.query)rows=rows.filter(p=>fold(p.name).includes(fold(a.query)));
  if(a.position)rows=rows.filter(p=>p.positions.includes(a.position.toUpperCase()));
  if(a.team)rows=rows.filter(p=>p.team===a.team.toUpperCase());
  if(a.available_only)rows=rows.filter(p=>p.available);
  if(a.fantasy_team)rows=rows.filter(p=>p.fantasy_team&&fold(p.fantasy_team).includes(fold(a.fantasy_team)));
  if(a.healthy_only)rows=rows.filter(p=>!p.injury);
  const key=a.sort_by||a.type||'ros';
  const keys={ros:p=>p.ros_rank??99999,dynasty:p=>p.dynasty_rank??99999,redraft:p=>p.redraft_market_rank??99999,trade_value:p=>-(p.trade_value??-1),playoff:p=>-(p.playoff_projection?.points??-1),fppg:p=>-(p.fppg??-999),last5_fppg:p=>-(p.last5_fppg??-999),trending_adds:p=>-(p.trending?.['24']?.adds??-1),trending_drops:p=>-(p.trending?.['24']?.drops??-1),trending_adds_7d:p=>-(p.trending?.['168']?.adds??-1),trending_drops_7d:p=>-(p.trending?.['168']?.drops??-1)};
  if(mode==='rankings'){const valid={ros:p=>p.ros_rank!=null,dynasty:p=>p.dynasty_rank!=null,redraft:p=>p.redraft_market_rank!=null,playoff:p=>p.playoff_projection?.points!=null&&p.playoff_projection.covered_weeks.length===p.playoff_projection.weeks.length};if(valid[key])rows=rows.filter(valid[key]);}
  const sort=keys[key]||keys.ros;rows.sort((a,b)=>sort(a)-sort(b)||(a.redraft_market_rank??99999)-(b.redraft_market_rank??99999)||(a.dynasty_rank??99999)-(b.dynasty_rank??99999));
  return {sport:'nfl',league_id:league.league_id,type:key,count:rows.length,showing:Math.min(rows.length,limit(a.limit,mode==='rankings'?50:25)),players:rows.slice(0,limit(a.limit,mode==='rankings'?50:25)).map(compact),sources:league.sources,market_format:league.market_format,playoff_weeks:league.playoff_weeks};
}
