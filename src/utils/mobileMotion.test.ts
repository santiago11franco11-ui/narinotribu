import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAmbientFlyerTilt,
  computeCanvasParallax,
  computeDragFlyerTilt,
  computeSecondaryCardOffset,
} from './mobileMotion';

test('computeAmbientFlyerTilt produces continuous 3D tilt, glare, and float on mobile and respects reducedMotion', () => {
  const reduced = computeAmbientFlyerTilt(2.5, { isCompactViewport: true, reducedMotion: true });
  assert.deepEqual(reduced, { rx: 0, ry: 0, gx: 50, gy: 50, floatY: 0 });

  const t1 = computeAmbientFlyerTilt(0.8, { isCompactViewport: true });
  const t2 = computeAmbientFlyerTilt(2.4, { isCompactViewport: true });

  // Values must evolve over time (non-static on mobile)
  assert.notEqual(t1.ry, t2.ry);
  assert.notEqual(t1.gx, t2.gx);
  assert.ok(Math.abs(t1.rx) <= 7);
  assert.ok(Math.abs(t1.ry) <= 7);
  assert.ok(t1.gx >= 8 && t1.gx <= 92);
  assert.ok(t1.gy >= 10 && t1.gy <= 90);

  // Gyroscope tilt blends responsively within safe angle clamps
  const tiltedRight = computeAmbientFlyerTilt(1.0, {
    isCompactViewport: true,
    gyro: { beta: 45, gamma: 25 },
  });
  const tiltedLeft = computeAmbientFlyerTilt(1.0, {
    isCompactViewport: true,
    gyro: { beta: 45, gamma: -25 },
  });
  assert.ok(tiltedRight.ry > tiltedLeft.ry);
  assert.ok(tiltedRight.gx > tiltedLeft.gx);
});

test('computeSecondaryCardOffset tightens horizontal spread on compact mobile screens and animates cleanly', () => {
  const desktopNext = computeSecondaryCardOffset({
    slot: 'next',
    isHovered: false,
    dragProgress: 0,
    isCompactViewport: false,
    ambientSec: 0,
  });
  const mobileNext = computeSecondaryCardOffset({
    slot: 'next',
    isHovered: false,
    dragProgress: 0,
    isCompactViewport: true,
    ambientSec: 0,
  });

  // Compact mobile offset is strictly tighter to prevent horizontal viewport overflow
  assert.ok(Math.abs(mobileNext.xPercent) < Math.abs(desktopNext.xPercent));
  assert.ok(mobileNext.xPercent > 0);

  const mobilePrev = computeSecondaryCardOffset({
    slot: 'prev',
    isHovered: false,
    dragProgress: 0,
    isCompactViewport: true,
    ambientSec: 0,
  });
  assert.ok(mobilePrev.xPercent < 0);

  // Drag progress promotes the incoming card closer to center and scales it up
  const promoted = computeSecondaryCardOffset({
    slot: 'next',
    isHovered: false,
    dragProgress: 0.9,
    isCompactViewport: true,
    ambientSec: 0,
  });
  assert.ok(promoted.scale > mobileNext.scale);
  assert.ok(promoted.xPercent < mobileNext.xPercent);
});

test('computeDragFlyerTilt returns directional 3D tilt and glare during mobile swipe', () => {
  const rightSwipe = computeDragFlyerTilt(90, 180);
  const leftSwipe = computeDragFlyerTilt(-90, 180);

  assert.ok(rightSwipe.rotateZ > 0);
  assert.ok(leftSwipe.rotateZ < 0);
  assert.ok(rightSwipe.ry > 0);
  assert.ok(leftSwipe.ry < 0);
  assert.ok(rightSwipe.gx > 50);
  assert.ok(leftSwipe.gx < 50);
});

test('computeCanvasParallax drives organic and scroll-linked background movement on mobile touch devices', () => {
  const reduced = computeCanvasParallax({
    pointerX: 0.8,
    pointerY: 0.2,
    scrollY: 500,
    phase: 2.1,
    isTouchDevice: true,
    reducedMotion: true,
  });
  assert.deepEqual(reduced, { px: 0, py: 0 });

  const touchA = computeCanvasParallax({
    pointerX: 0.5,
    pointerY: 0.5,
    scrollY: 0,
    phase: 0.6,
    isTouchDevice: true,
  });
  const touchB = computeCanvasParallax({
    pointerX: 0.5,
    pointerY: 0.5,
    scrollY: 420,
    phase: 2.1,
    isTouchDevice: true,
  });

  // Even with a stationary center pointer (no mouse), mobile background parallax moves smoothly
  assert.notEqual(touchA.px, touchB.px);
  assert.notEqual(touchA.py, touchB.py);
});
