// ============================================================
//  Caravan 0.1: THE SOUND-EVENT BUS
// ============================================================
// Every system announces what happens by name, on one bus. Nothing plays yet:
// the score and the sound design are the user's own work and go in near the end
// (Phase 8). When they do, the audio engine only has to subscribe here.
//
//   SOUND.emit('city.enter:persian', { id: 'tabriz' })   announce an event
//   SOUND.on('city.enter:*', fn)                          listen (returns an unsubscribe function)
//   SOUND.on('*', fn)                                     listen to everything
//   SOUND.music('road')                                   set the music state; emits music.state:<name> only on a change
//   SOUND.log / SOUND.counts                              the last 200 events and a tally (admin Debug tab, window.__sound)
//
// Names are dotted: <system>.<event>[:<detail>]. A listener on 'a.b:*' hears 'a.b:anything'
// and on 'a.*' hears every 'a.' event. Listeners never break the game: their errors are caught.
//
// Events wired in Caravan 0.1 (see claude/silk-road-new-design.md, "Sound hooks"):
//   game.start:<mode>            free, journey, continue
//   city.enter:<culture>          { id }      city.leave:<culture> { id }
//   day.dawn                      { day }     one per day passed on the road (distance-based until Phase 1's clock)
//   season.change:<season>        { day }
//   encounter.spotted:<id>        { title }   an old event card opens (Phase 2 turns these into encounters)
//   encounter.choice:<id>         { i, ok }
//   combat.start:<kind>           practice or a story fight     combat.end:<kind>
//   trade.buy / trade.sell        { g, n }
//   ui.open:<panel>               market, stables, guild, journal…    ui.close
//   map.open / map.close, pause.open / pause.close
//   music.state:<name>            road, city, tension, combat (derived from the events above)
// Added in Caravan 0.2:
//   terrain.altitude:<band>       { y }       lowland, upland, highland, high (ground height bands)
//   road.pass:<name>              { rise }    reaching the top of a pass (named, or <cityA>-<cityB>)
(() => {
  const subs = [];
  const log = [];
  const counts = {};
  let state = null;
  const match = (pat, name) => {
    if (pat === '*' || pat === name) return true;
    if (pat.endsWith('*')) return name.startsWith(pat.slice(0, -1));
    return false;
  };
  function emit(name, data) {
    const ev = { name, data: data || null, t: performance.now() };
    log.push(ev);
    if (log.length > 200) log.shift();
    counts[name] = (counts[name] || 0) + 1;
    for (const s of subs.slice())
      if (match(s.pat, name)) {
        try {
          s.fn(ev);
        } catch (e) {
          console.warn('[sound] listener failed on', name, e);
        }
      }
    return ev;
  }
  function on(pat, fn) {
    const s = { pat, fn };
    subs.push(s);
    return () => {
      const i = subs.indexOf(s);
      if (i >= 0) subs.splice(i, 1);
    };
  }
  function music(name) {
    if (name === state) return;
    state = name;
    emit('music.state:' + name);
  }
  // the music state follows the game's own events until the audio engine decides otherwise
  let combatOn = false,
    inCity = false,
    inEncounter = false;
  const settle = () => music(combatOn ? 'combat' : inEncounter ? 'tension' : inCity ? 'city' : 'road');
  on('combat.start:*', () => {
    combatOn = true;
    settle();
  });
  on('combat.end:*', () => {
    combatOn = false;
    settle();
  });
  on('encounter.spotted:*', () => {
    inEncounter = true;
    settle();
  });
  on('encounter.end', () => {
    inEncounter = false;
    settle();
  });
  on('city.enter:*', () => {
    inCity = true;
    settle();
  });
  on('city.leave:*', () => {
    inCity = false;
    settle();
  });
  on('game.start:*', () => settle());
  window.SOUND = {
    emit,
    on,
    music,
    log,
    counts,
    get state() {
      return state;
    },
  };
  window.__sound = window.SOUND;
})();
