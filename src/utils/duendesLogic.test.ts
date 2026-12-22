import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DUENDE_SPOTS,
  MAX_DUENDE_COUNT,
  MIN_DUENDE_COUNT,
  applyCursorRepel,
  applyDuendeActivityCommand,
  areAnyLightsLit,
  clampDuendeCount,
  createDefaultPanelConfig,
  createDuendeSwarm,
  createInitialDuendeState,
  createInitialRoamingDuendes,
  gatherRoamingDuendesNear,
  getDefaultZoneLayout,
  getNextDuendeGreeting,
  markDuendeDiscovered,
  resizeDuendeSwarm,
  resolveBubbleVerticalPlacement,
  serializeDuendeState,
  serializePanelConfig,
  shouldShowDuendesOnPath,
  stepDuendePhysics,
  stepRoamingDuendes,
  toggleAllNightLights,
  toggleSpotLight,
} from './duendesLogic';

test('DUENDE_SPOTS includes all requested playful activities', () => {
  const kinds = new Set(DUENDE_SPOTS.map((s) => s.kind));
  assert.equal(kinds.has('peek_lantern'), true);
  assert.equal(kinds.has('play_pair'), true);
  assert.equal(kinds.has('rappel'), true);
  assert.equal(kinds.has('camp_fire'), true);
  assert.equal(kinds.has('water_bath'), true);
  assert.equal(DUENDE_SPOTS.length, 5);
});

test('createInitialDuendeState gracefully handles null and corrupted JSON', () => {
  const fresh = createInitialDuendeState(null);
  assert.deepEqual(fresh.discoveredIds, []);
  assert.equal(fresh.fireLit, true);
  assert.equal(fresh.splashCount, 0);

  const corrupt = createInitialDuendeState('{broken-json');
  assert.deepEqual(corrupt.discoveredIds, []);
  assert.equal(corrupt.fireLit, true);
});

test('createInitialDuendeState filters invalid spot IDs and deduplicates valid ones', () => {
  const restored = createInitialDuendeState(
    JSON.stringify({
      discoveredIds: ['asomado_sendero', 'invalid_spot', 'asomado_sendero', 'pareja_rapel'],
      fireLit: false,
      lanternsLit: { patrulla_linternas: true, fake_spot: true },
      splashCount: 3,
    })
  );

  assert.deepEqual(restored.discoveredIds, ['asomado_sendero', 'pareja_rapel']);
  assert.equal(restored.fireLit, false);
  assert.equal(restored.lanternsLit.patrulla_linternas, true);
  assert.equal(restored.lanternsLit.fake_spot, undefined);
  assert.equal(restored.splashCount, 3);
});

test('markDuendeDiscovered records new discoveries idempotently and increments water splashCount', () => {
  let state = createInitialDuendeState(null);

  const first = markDuendeDiscovered(state, 'campamento_fogata');
  assert.equal(first.isNewDiscovery, true);
  assert.equal(first.discoveredCount, 1);
  assert.equal(first.totalSpots, 5);
  assert.equal(first.nextState.splashCount, 0);
  state = first.nextState;

  const duplicate = markDuendeDiscovered(state, 'campamento_fogata');
  assert.equal(duplicate.isNewDiscovery, false);
  assert.equal(duplicate.discoveredCount, 1);
  state = duplicate.nextState;

  const bath = markDuendeDiscovered(state, 'laguna_termas');
  assert.equal(bath.isNewDiscovery, true);
  assert.equal(bath.discoveredCount, 2);
  assert.equal(bath.nextState.splashCount, 1);

  const bathAgain = markDuendeDiscovered(bath.nextState, 'laguna_termas');
  assert.equal(bathAgain.isNewDiscovery, false);
  assert.equal(bathAgain.nextState.splashCount, 2);
});

test('toggleSpotLight and toggleAllNightLights control campfire and lanterns cleanly', () => {
  let state = createInitialDuendeState(null);
  assert.equal(state.fireLit, true);

  state = toggleSpotLight(state, 'campamento_fogata', 'fire');
  assert.equal(state.fireLit, false);

  state = toggleSpotLight(state, 'patrulla_linternas', 'lantern');
  assert.equal(state.lanternsLit.patrulla_linternas, true);

  state = toggleAllNightLights(state, false);
  assert.equal(areAnyLightsLit(state), false);
  assert.equal(state.fireLit, false);
  assert.equal(state.lanternsLit.asomado_sendero, false);
  assert.equal(state.lanternsLit.patrulla_linternas, false);

  state = toggleAllNightLights(state, true);
  assert.equal(areAnyLightsLit(state), true);
  assert.equal(state.fireLit, true);
  assert.equal(state.lanternsLit.asomado_sendero, true);
  assert.equal(state.lanternsLit.patrulla_linternas, true);
});

test('getNextDuendeGreeting rotates greetings deterministically', () => {
  const spot = DUENDE_SPOTS[0];
  const g0 = getNextDuendeGreeting(spot, 0);
  const g1 = getNextDuendeGreeting(spot, 1);
  const gWrap = getNextDuendeGreeting(spot, spot.greetings.length);
  assert.notEqual(g0, g1);
  assert.equal(g0, gWrap);
});

test('shouldShowDuendesOnPath hides playground on /admin and shows on public routes', () => {
  assert.equal(shouldShowDuendesOnPath('/'), true);
  assert.equal(shouldShowDuendesOnPath('/expediciones'), true);
  assert.equal(shouldShowDuendesOnPath('/guias'), true);
  assert.equal(shouldShowDuendesOnPath('/admin'), false);
  assert.equal(shouldShowDuendesOnPath('/admin/panel'), false);
});

test('serializeDuendeState round-trips through createInitialDuendeState', () => {
  const initial = markDuendeDiscovered(createInitialDuendeState(null), 'pareja_rapel').nextState;
  const serialized = serializeDuendeState(initial);
  const parsed = createInitialDuendeState(serialized);
  assert.deepEqual(parsed, initial);
});

test('stepRoamingDuendes moves walkers freely and pairs nearby duendes to interact', () => {
  let walkers = createInitialRoamingDuendes();
  assert.equal(walkers.length, 3);

  let sawPlayPair = false;
  let sawPeerBanter = false;

  for (let tick = 1; tick <= 6; tick++) {
    walkers = stepRoamingDuendes(walkers, tick);
    for (const d of walkers) {
      assert.ok(d.xPercent >= 12 && d.xPercent <= 86);
    }
    const paired = walkers.filter((d) => d.partnerId !== null);
    if (paired.length >= 2 && paired.some((d) => d.mood === 'playing')) {
      sawPlayPair = true;
    }
    if (paired.some((d) => typeof d.chatter === 'string' && d.chatter.length > 0)) {
      sawPeerBanter = true;
    }
  }

  assert.equal(sawPlayPair, true, 'Expected nearby roaming duendes to pair up and play');
  assert.equal(sawPeerBanter, true, 'Expected paired duendes to emit peer banter');
});

test('gatherRoamingDuendesNear invites free duendes toward clicked target without leaving meadow bounds', () => {
  const walkers = createInitialRoamingDuendes();
  const gatheredLeft = gatherRoamingDuendesNear(walkers, 10);
  for (const d of gatheredLeft) {
    assert.ok(d.targetXPercent >= 14 && d.targetXPercent <= 86);
    assert.equal(d.mood, 'playing');
  }
});

test('resolveBubbleVerticalPlacement opens below when near top viewport edge so Navbar never hides dialog', () => {
  assert.equal(resolveBubbleVerticalPlacement(88), 'below');
  assert.equal(resolveBubbleVerticalPlacement(180), 'below');
  assert.equal(resolveBubbleVerticalPlacement(420), 'above');
  assert.equal(resolveBubbleVerticalPlacement(700), 'above');
});

test('clampDuendeCount and panel config round-trip within 2-20 bounds', () => {
  assert.equal(clampDuendeCount(0), MIN_DUENDE_COUNT);
  assert.equal(clampDuendeCount(55), MAX_DUENDE_COUNT);
  assert.equal(clampDuendeCount(8), 8);

  const cfg = createDefaultPanelConfig(
    serializePanelConfig({
      count: 14,
      zones: { camp: false, fire: true, river: true, rappel: false },
      expanded: true,
    })
  );
  assert.equal(cfg.count, 14);
  assert.equal(cfg.zones.camp, false);
  assert.equal(cfg.zones.rappel, false);
  assert.equal(cfg.expanded, true);
});

test('createDuendeSwarm and resizeDuendeSwarm manage 2..20 actors cleanly', () => {
  const layout = getDefaultZoneLayout(1440, 900);
  const swarm = createDuendeSwarm(8, layout);
  assert.equal(swarm.length, 8);
  assert.equal(swarm.some((a) => a.state === 'rappel_descend'), true);
  assert.equal(swarm.some((a) => a.state === 'bathing' && a.inWater), true);

  const bigger = resizeDuendeSwarm(swarm, 16, layout);
  assert.equal(bigger.length, 16);

  const smaller = resizeDuendeSwarm(bigger, 3, layout);
  assert.equal(smaller.length, 3);
});

test('applyDuendeActivityCommand routes swarm to fire, camp, river, rappel, and party', () => {
  const layout = getDefaultZoneLayout(1440, 900);
  const swarm = createDuendeSwarm(8, layout);

  const fire = applyDuendeActivityCommand(swarm, 'fire', layout);
  assert.equal(fire.every((a) => a.state === 'campfire'), true);

  const camp = applyDuendeActivityCommand(swarm, 'camp', layout);
  assert.equal(camp.every((a) => a.state === 'camping'), true);

  const river = applyDuendeActivityCommand(swarm, 'river', layout);
  assert.equal(river.every((a) => a.state === 'bathing'), true);

  const rappel = applyDuendeActivityCommand(swarm, 'rappel', layout);
  assert.equal(rappel.every((a) => a.state === 'rappel_climb'), true);

  const party = applyDuendeActivityCommand(swarm, 'party', layout);
  assert.equal(party.every((a) => a.state === 'party'), true);
});

test('stepDuendePhysics transitions rappelling duende down rope and detaches at bottom', () => {
  const layout = getDefaultZoneLayout(1280, 720);
  const zones = { camp: true, fire: true, river: true, rappel: true };
  let actors = createDuendeSwarm(2, layout);
  const rappellerIndex = actors.findIndex((a) => a.state === 'rappel_descend');
  assert.ok(rappellerIndex >= 0);

  const startY = actors[rappellerIndex].y;
  for (let i = 0; i < 15; i++) {
    actors = stepDuendePhysics(actors, 0.04, layout, zones, i * 0.04);
  }
  assert.ok(actors[rappellerIndex].y > startY, 'Rappelling duende must descend along the rope');

  // Step until landing at bottom
  for (let i = 0; i < 400; i++) {
    actors = stepDuendePhysics(actors, 0.04, layout, zones, 0.6 + i * 0.04);
    if (actors[rappellerIndex].state !== 'rappel_descend') break;
  }
  assert.notEqual(actors[rappellerIndex].state, 'rappel_descend');
});

test('applyCursorRepel collides with nearby duendes and swings rappelling duendes', () => {
  const layout = getDefaultZoneLayout(1440, 900);
  const actors = createDuendeSwarm(4, layout);
  const runner = actors[0];
  const rappeller = actors[1];

  const runnerHit = applyCursorRepel(actors, runner.x + 8, runner.y + 4, 80);
  assert.equal(runnerHit.collidedIds.includes(runner.id), true);
  assert.equal(runnerHit.nextActors[0].state, 'scared');
  assert.ok(runnerHit.nextActors[0].vx < 0, 'Runner should scatter left away from cursor on its right');

  const rappelHit = applyCursorRepel(actors, rappeller.x + 6, rappeller.y, 80);
  assert.equal(rappelHit.collidedIds.includes(rappeller.id), true);
  assert.ok(rappelHit.nextActors[1].ropeSwingX !== 0, 'Rappeller should swing on rope when bumped');
});

test('stepDuendePhysics releases duendes when their active zone is toggled off', () => {
  const layout = getDefaultZoneLayout(1440, 900);
  const actors = applyDuendeActivityCommand(createDuendeSwarm(4, layout), 'river', layout);
  const stepped = stepDuendePhysics(
    actors,
    0.04,
    layout,
    { camp: true, fire: true, river: false, rappel: true },
    1
  );
  assert.equal(stepped.every((a) => a.state === 'running' && !a.inWater), true);
});

