import { sharedTrackSurfaceSolver } from './surface-sampler.js';
import { CollisionSystem } from './collision-utils.js';

/**
 * Full Armored Tracked-Vehicle Drivetrain, Torque, Momentum, Steering & Suspension Physics Engine.
 *
 * Implements:
 * 1. Engine throttle spool + multi-stage torque curve (high low-end launch torque tapering into top speed).
 * 2. Authentic armored momentum & rolling resistance when coasting + crisp hydro-mechanical braking on reversal.
 * 3. Speed-mapped steering (agile pivot at rest, progressive cruise turn rate, stability-damped boost carving)
 *    with smooth angular momentum & reverse steering inversion.
 * 4. Track cleat lateral grip + subtle high-speed cornering drift.
 * 5. Dynamic chassis suspension nodes (acceleration squat, brake dive, cornering roll, bump heave)
 *    and differential left/right caterpillar tread & wheel animation sync.
 */
export class TankVehiclePhysics {
  constructor() {
    this.config = {
      maxForwardSpeed: 10.2,     // ~36.7 km/h normal cruise top speed
      maxBoostSpeed: 17.5,       // ~63.0 km/h turbine boost top speed
      maxReverseSpeed: 6.2,      // ~22.3 km/h reverse top speed
      peakForwardAccel: 24.0,    // m/s^2 crisp launch torque
      boostAccelMultiplier: 1.78,
      reverseAccel: 18.5,
      brakeDecel: 34.0,          // m/s^2 responsive active braking when opposing velocity
      rollingDrag: 1.1,          // m/s^2 passive track rolling resistance (preserves heavy coasting momentum)
      aeroDragCoeff: 0.02,       // quadratic aerodynamic & gear friction drag
      throttleAttackRate: 30.0,  // Zero-latency keyboard throttle engagement
      throttleReleaseRate: 24.0,

      // Speed-mapped steering curve (rad/s)
      pivotYawRate: 2.65,        // standstill/low-speed differential pivot
      cruiseYawRate: 1.85,       // mid-to-high speed carving
      boostYawRate: 1.32,        // high-speed stability under boost
      reverseYawRate: 1.75,
      steerAttackRate: 34.0,     // Instant keyboard steering response
      steerReleaseRate: 14.0,    // Clean angular momentum decay without sluggishness
      yawInertiaAccel: 26.0,     // Responsive rotational acceleration toward targetYaw

      // Track cleat lateral grip & airborne retention
      lateralGripLow: 16.5,      // strong track bite at low speed
      lateralGripHigh: 10.2,     // controlled slide at boost speed
      airAccelFactor: 0.35,
      airYawFactor: 0.32,

      // Suspension visuals on chassis body node
      maxSquatRad: 0.068,        // ~3.9 deg pitch squat/dive
      maxRollRad: 0.075,         // ~4.3 deg cornering lean
      suspensionStiffness: 18.0,
      suspensionDamping: 7.2,
      trackHalfGauge: 0.62,      // half distance between left and right tracks for differential spin

      // Boost Energy Capacitor (strategic bursts + fast recharge)
      boostDrainPerSec: 17.5,
      boostRechargePerSec: 23.0,
      boostMinRestartEnergy: 12.0
    };

    this._baseConfig = { ...this.config };
    this._collision = new CollisionSystem();
    this._surfaceIsGrass = false;

    this.state = {
      throttle: 0,
      steer: 0,
      forwardSpeed: 0,
      lateralSpeed: 0,
      prevForwardSpeed: 0,
      yawRate: 0,
      longAccel: 0,
      latAccel: 0,
      rpm: 780,
      gear: 'NEUT',
      isBraking: false,
      isBoosting: false,
      boostEnergy: 100,
      boostOverheated: false,
      isMoving: false,
      surfaceType: 'asphalt',
      suspPitch: 0,
      suspRoll: 0,
      suspHeave: 0,
      suspHeaveVel: 0,
      lastSupportY: null,
      leftTrackSpeed: 0,
      rightTrackSpeed: 0
    };

    this._publishGlobalTelemetry();
  }

  _moveToward(cur, target, maxDelta) {
    if (Math.abs(target - cur) <= maxDelta) return target;
    return cur + Math.sign(target - cur) * maxDelta;
  }

  /**
   * Apply optional Tank Class performance multipliers (Scout / Brawler / Destroyer)
   * while preserving baseline defaults in Free Roam & Classic Skirmish.
   */
  setClassProfile(profile = null) {
    const b = this._baseConfig;
    if (!profile) {
      Object.assign(this.config, b);
      return;
    }
    this.config.maxForwardSpeed = b.maxForwardSpeed * (profile.speedMul ?? 1);
    this.config.maxBoostSpeed = b.maxBoostSpeed * (profile.boostMul ?? profile.speedMul ?? 1);
    this.config.maxReverseSpeed = b.maxReverseSpeed * (profile.speedMul ?? 1);
    this.config.peakForwardAccel = b.peakForwardAccel * (profile.accelMul ?? 1);
    this.config.pivotYawRate = b.pivotYawRate * (profile.turnMul ?? 1);
    this.config.cruiseYawRate = b.cruiseYawRate * (profile.turnMul ?? 1);
  }

  refillBoost(amount = 100) {
    this.state.boostEnergy = Math.min(100, Math.max(0, (this.state.boostEnergy || 0) + amount));
    if (this.state.boostEnergy >= this.config.boostMinRestartEnergy) {
      this.state.boostOverheated = false;
    }
    this._publishGlobalTelemetry();
  }

  _extractDriveCommands(rawInput, isMobilePro, robotControl) {
    let forwardAxis = 0;
    let steerAxis = 0;
    let wantBoost = Boolean(rawInput?.boost);

    if (isMobilePro && window.__mobileDriveState?.active) {
      const ms = window.__mobileDriveState;
      const hasDiscrete = Boolean(ms.forward || ms.backward || ms.left || ms.right);
      forwardAxis = hasDiscrete ? ((ms.forward ? 1 : 0) - (ms.backward ? 1 : 0)) : (ms.throttle || 0);
      steerAxis = hasDiscrete ? ((ms.left ? 1 : 0) - (ms.right ? 1 : 0)) : (ms.steer || 0);
      if (ms.boost) wantBoost = true;
    } else if (robotControl.controller?.isTouch && !window.__useProMobileHUD) {
      // Legacy touch fallback
      const md = rawInput?.moveDirection;
      const len = md ? md.length() : 0;
      if (len > 0.05) {
        const touchDir = robotControl.getTouchMoveDirection?.(md);
        const hullFwd = robotControl.getDirection();
        if (touchDir) {
          const dot = hullFwd.dot(touchDir);
          forwardAxis = Math.max(-0.7, Math.min(1, dot * len));
          const curYaw = Math.atan2(-hullFwd.z, hullFwd.x);
          const tgtYaw = Math.atan2(-touchDir.z, touchDir.x);
          let err = tgtYaw - curYaw;
          if (err > Math.PI) err -= Math.PI * 2;
          if (err < -Math.PI) err += Math.PI * 2;
          steerAxis = Math.max(-1, Math.min(1, err * 1.8));
        }
      }
    } else {
      // Desktop WASD / GrabMode override (matching existing forward/backward sign mapping in B1Nq4Kq6)
      let f = (rawInput?.forward ? -1 : 0) + (rawInput?.backward ? 1 : 0);
      let st = (rawInput?.left ? 1 : 0) + (rawInput?.right ? -1 : 0);
      if (robotControl.world?.grabMode?.grabbedObject && robotControl.controller?.keyPressed) {
        const kp = robotControl.controller.keyPressed;
        f = (kp.has('KeyS') ? -1 : 0) + (kp.has('KeyW') ? 1 : 0);
        st = (kp.has('KeyA') ? 1 : 0) + (kp.has('KeyD') ? -1 : 0);
      }
      forwardAxis = Math.max(-1, Math.min(1, f));
      steerAxis = Math.max(-1, Math.min(1, st));
    }

    if (Math.abs(forwardAxis) < 0.04) forwardAxis = 0;
    if (Math.abs(steerAxis) < 0.04) steerAxis = 0;

    return { forwardAxis, steerAxis, wantBoost };
  }

  _computeTorqueAccel(throttle, vFwd, topFwd, isBoosting) {
    const c = this.config;
    if (throttle === 0) return 0;

    // Opposing current motion -> strong hydro-mechanical braking torque
    if (throttle > 0 && vFwd < -0.15) {
      return c.brakeDecel * throttle;
    }
    if (throttle < 0 && vFwd > 0.15) {
      return c.brakeDecel * throttle;
    }

    if (throttle > 0) {
      const ratio = Math.max(0, Math.min(1.05, vFwd / Math.max(0.5, topFwd)));
      // Diesel torque bell-shape: 1.38x punch off the line, tapering cleanly at top speed
      const torqueCurve = ratio < 0.35
        ? 1.38 - ratio * 0.4
        : Math.max(0.18, 1.24 * (1 - Math.pow((ratio - 0.35) / 0.7, 1.35)));
      const boostMul = isBoosting ? c.boostAccelMultiplier : 1.0;
      return throttle * c.peakForwardAccel * boostMul * torqueCurve;
    } else {
      const revRatio = Math.max(0, Math.min(1.05, -vFwd / c.maxReverseSpeed));
      const revCurve = Math.max(0.2, 1.25 * (1 - revRatio * 0.85));
      return throttle * c.reverseAccel * revCurve;
    }
  }

  _computeSpeedMappedMaxYaw(vFwd, throttle, isBoosting) {
    const c = this.config;
    const absV = Math.abs(vFwd);

    if (throttle < -0.05 || vFwd < -1.0) {
      return c.reverseYawRate;
    }
    if (absV <= 1.8) {
      // Smooth blend from brisk low-speed pivot to normal cruise carving
      const t = absV / 1.8;
      return c.pivotYawRate + (c.cruiseYawRate * 1.15 - c.pivotYawRate) * t;
    }
    if (absV <= c.maxForwardSpeed) {
      const t = (absV - 1.8) / Math.max(0.5, c.maxForwardSpeed - 1.8);
      return c.cruiseYawRate * 1.15 + (c.cruiseYawRate - c.cruiseYawRate * 1.15) * t;
    }
    const over = Math.min(1, (absV - c.maxForwardSpeed) / Math.max(1, c.maxBoostSpeed - c.maxForwardSpeed));
    const highBase = isBoosting ? c.boostYawRate : c.cruiseYawRate * 0.92;
    return c.cruiseYawRate + (highBase - c.cruiseYawRate) * over;
  }

  _computeGearAndRpm(vFwd, isBoosting, throttle, isBraking) {
    const absV = Math.abs(vFwd);
    const kmh = absV * 3.6;
    let gear = 'NEUT';
    let gearSpanLow = 0;
    let gearSpanHigh = 15;

    if (isBraking && kmh > 3) {
      gear = 'BRK';
      gearSpanLow = 0;
      gearSpanHigh = 35;
    } else if (vFwd < -0.6) {
      gear = 'REV';
      gearSpanLow = 0;
      gearSpanHigh = 22;
    } else if (kmh < 1.2 && Math.abs(throttle) < 0.05) {
      gear = 'NEUT';
      gearSpanLow = 0;
      gearSpanHigh = 12;
    } else if (isBoosting || kmh > 35.5) {
      gear = 'BOOST';
      gearSpanLow = 28;
      gearSpanHigh = 61;
    } else if (kmh < 11) {
      gear = '1ST';
      gearSpanLow = 0;
      gearSpanHigh = 12;
    } else if (kmh < 20) {
      gear = '2ND';
      gearSpanLow = 9;
      gearSpanHigh = 21;
    } else if (kmh < 29) {
      gear = '3RD';
      gearSpanLow = 18;
      gearSpanHigh = 30;
    } else {
      gear = '4TH';
      gearSpanLow = 27;
      gearSpanHigh = 36;
    }

    const frac = Math.max(0, Math.min(1, (kmh - gearSpanLow) / Math.max(1, gearSpanHigh - gearSpanLow)));
    const targetRpm = gear === 'NEUT'
      ? 780 + Math.abs(throttle) * 650
      : (isBoosting ? 2450 + frac * 1350 : 1250 + frac * 1850);

    return { gear, targetRpm };
  }

  /**
   * Execute one fixed physics substep (`deltaTime = 1/60` typ).
   * Directly drives `robotRigidBody` linear & angular velocity and notifies moving/boost events.
   */
  stepPhysics(robotControl, deltaTime, rawInput, eventBus) {
    const pw = robotControl?.physicsWorld;
    const rb = pw?.robotRigidBody;
    const robot = robotControl?.robotInstance;
    if (!pw || !rb || !robot || !pw.isInit || !pw.robotBodyReady || !pw.enabled) return false;

    const dt = Math.min(0.05, Math.max(1e-4, deltaTime || 1 / 60));
    if (!this._dampingConfigured) {
      this._dampingConfigured = true;
      try {
        rb.setLinearDamping?.(0.04);
        rb.setAngularDamping?.(0.04);
        rb.setCcdEnabled?.(true);
        if (pw.robotCollider) {
          pw.robotCollider.setFriction?.(0.02);
          pw.robotCollider.setRestitution?.(0.02);
        }
        // Gentle obstacle slide instead of violent center-of-mass bounceback
        if (robot.collisionConfig) {
          robot.collisionConfig.angularMultiplier = 0.08;
          robot.collisionConfig.pushBackMultiplier = 0.06;
        }
        pw.collisionAngularMultiplier = 0.08;
        pw.collisionPushBackMultiplier = 0.06;
      } catch {}
    }
    const isMenu = Boolean(window.isGameMenuOpen);
    const isChatting = Boolean(window.__wwtChatOpen);
    const disabled = Boolean(robot.isDead || robot.isStunned || isMenu || isChatting);

    const { forwardAxis: rawFwdAxis, steerAxis, wantBoost } = disabled
      ? { forwardAxis: 0, steerAxis: 0, wantBoost: false }
      : this._extractDriveCommands(rawInput, Boolean(window.__mobileDriveState?.active), robotControl);

    const s = this.state;
    const c = this.config;

    // Strategic Boost Capacitor: allows ~5.7s full burst and recharges when released
    const rawWantBoost = !disabled && Boolean(wantBoost || window.__wwt?.bridge?.isBoosting);
    if (s.boostOverheated && s.boostEnergy >= c.boostMinRestartEnergy && !rawWantBoost) {
      s.boostOverheated = false;
    }
    const boostAllowed = rawWantBoost && !s.boostOverheated && s.boostEnergy > 0.5;
    if (boostAllowed) {
      s.boostEnergy = Math.max(0, s.boostEnergy - c.boostDrainPerSec * dt);
      if (s.boostEnergy <= 0.5) s.boostOverheated = true;
    } else {
      s.boostEnergy = Math.min(100, s.boostEnergy + c.boostRechargePerSec * dt);
      if (s.boostEnergy >= c.boostMinRestartEnergy) s.boostOverheated = false;
    }

    // Sync boost SFX/flame/body states; Shift alone triggers forward turbine boost surge cleanly!
    const boostActive = boostAllowed;
    const forwardAxis = (boostActive && rawFwdAxis === 0) ? 0.92 : rawFwdAxis;
    if (boostActive !== robotControl.wasBoosting) {
      eventBus?.emit('player:boost', boostActive);
      robotControl.wasBoosting = boostActive;
    }
    document.body.classList.toggle('is-boosting', boostActive);

    const baseSpeed = robot.speed || 8.5;
    const boostTarget = Math.max(this.config.maxBoostSpeed, baseSpeed * (robot.boostSpeed || 1.9));
    const boostRate = boostActive ? 4.8 : -8.5;
    robot.currentSpeed = Math.max(
      this.config.maxForwardSpeed,
      Math.min(boostTarget, (robot.currentSpeed || this.config.maxForwardSpeed) + (boostTarget - this.config.maxForwardSpeed) * boostRate * dt)
    );

    const pos = rb.translation();
    const lin = rb.linvel();
    const ang = rb.angvel();
    const dir = robotControl.getDirection();
    const rightX = -dir.z;
    const rightZ = dir.x;

    // Detect road vs outer grassland surface for subtle traction & tread dust behavior
    const grassDensity = robotControl.world?.terrain?.getGrassDensityAt?.(pos.x, pos.z) ?? 0;
    this._surfaceIsGrass = grassDensity > 0.45 && pos.y < 2.2;
    s.surfaceType = this._surfaceIsGrass ? 'grass' : 'asphalt';
    const surfGripMul = this._surfaceIsGrass ? 0.93 : 1.0;

    // Decompose current planar world velocity into hull-local (vFwd, vLat)
    const vFwd = lin.x * dir.x + lin.z * dir.z;
    const vLat = lin.x * rightX + lin.z * rightZ;

    // Smooth engine throttle & steering spool
    const thrRate = Math.abs(forwardAxis) >= Math.abs(s.throttle) ? c.throttleAttackRate : c.throttleReleaseRate;
    s.throttle += (forwardAxis - s.throttle) * (1 - Math.exp(-thrRate * dt));
    if (Math.abs(s.throttle) < 0.005 && forwardAxis === 0) s.throttle = 0;

    // Reverse steering inversion (realistic car/tank reverse turn feel)
    const isReversing = forwardAxis < -0.05 || (forwardAxis === 0 && vFwd < -1.1);
    let effectiveSteerCmd = isReversing ? -steerAxis : steerAxis;

    // Auto-Hull-Follow-Turret Mode: when driving forward (W / Mobile Fwd / Boost) without manual A/D,
    // smoothly rotate the hull to align behind the turret aim direction so boost is always behind aim.
    const wantAutoHull = window.__wwtAutoHullAlign !== false;
    const isDrivingForward = (!window.__mobileDriveState?.active && rawFwdAxis < -0.05) ||
      (window.__mobileDriveState?.active && rawFwdAxis > 0.05) ||
      (boostActive && rawFwdAxis === 0);
    if (wantAutoHull && isDrivingForward && Math.abs(steerAxis) < 0.05) {
      let aimX = 0;
      let aimZ = 0;
      if (robotControl.aimDir && robotControl.aimDir.lengthSq() > 0.01) {
        aimX = robotControl.aimDir.x;
        aimZ = robotControl.aimDir.z;
      } else if (robotControl.camera?.instance) {
        const cd = this._tmpCamDir ||= new dir.constructor();
        robotControl.camera.instance.getWorldDirection(cd);
        aimX = cd.x;
        aimZ = cd.z;
      }
      const aimLen = Math.hypot(aimX, aimZ);
      if (aimLen > 0.01) {
        aimX /= aimLen;
        aimZ /= aimLen;
        const frontX = -dir.x;
        const frontZ = -dir.z;
        const curFrontYaw = Math.atan2(-frontZ, frontX);
        const tgtYaw = Math.atan2(-aimZ, aimX);
        let err = tgtYaw - curFrontYaw;
        if (err > Math.PI) err -= Math.PI * 2;
        if (err < -Math.PI) err += Math.PI * 2;
        if (Math.abs(err) > 0.035) {
          effectiveSteerCmd = Math.max(-1, Math.min(1, err * 2.35));
        }
      }
    }
    const strRate = Math.abs(effectiveSteerCmd) >= Math.abs(s.steer) ? c.steerAttackRate : c.steerReleaseRate;
    s.steer += (effectiveSteerCmd - s.steer) * (1 - Math.exp(-strRate * dt));
    if (Math.abs(s.steer) < 0.005 && effectiveSteerCmd === 0) s.steer = 0;

    const topFwd = boostActive ? boostTarget : this.config.maxForwardSpeed;
    const isBraking = (forwardAxis > 0.05 && vFwd < -0.2) || (forwardAxis < -0.05 && vFwd > 0.2);

    let nextVFwd = vFwd;
    let nextVLat = vLat;
    let nextYawRate = ang.y;

    if (robot.isAirborne) {
      // Reduced airborne momentum authority
      nextVFwd += s.throttle * c.peakForwardAccel * c.airAccelFactor * dt;
      nextVFwd *= Math.exp(-0.35 * dt);
      const airTargetYaw = effectiveSteerCmd * c.cruiseYawRate * c.airYawFactor;
      nextYawRate += (airTargetYaw - nextYawRate) * (1 - Math.exp(-3.5 * dt));
    } else {
      // 1. Torque & longitudinal momentum + braking + rolling resistance
      const driveAccel = this._computeTorqueAccel(s.throttle, vFwd, topFwd, boostActive);
      if (driveAccel !== 0) {
        const candidateV = vFwd + driveAccel * dt;
        // Clamp crossing zero cleanly on brake before reversing unless still holding reverse after stop
        if (isBraking && Math.sign(vFwd) !== 0 && Math.sign(candidateV) !== Math.sign(vFwd)) {
          nextVFwd = 0;
        } else {
          nextVFwd = candidateV;
        }
      } else {
        // Genuine armored momentum coasting with subtle rolling + aero drag
        const speedMag = Math.abs(vFwd);
        if (speedMag > 0.02) {
          const passiveDecel = (c.rollingDrag + c.aeroDragCoeff * speedMag * speedMag) * dt;
          nextVFwd = Math.sign(vFwd) * Math.max(0, speedMag - passiveDecel);
        } else {
          nextVFwd = 0;
        }
      }

      // Clamp hard max velocity caps smoothly
      nextVFwd = Math.max(-c.maxReverseSpeed, Math.min(boostTarget, nextVFwd));

      // 2. Speed-mapped steering & angular momentum
      const absSteer = Math.abs(s.steer);
      if (absSteer > 0.01) {
        const allowedYaw = this._computeSpeedMappedMaxYaw(nextVFwd, forwardAxis, boostActive);
        const targetYaw = s.steer * allowedYaw;
        const yawAlpha = 1 - Math.exp(-c.yawInertiaAccel * dt);
        nextYawRate = ang.y + (targetYaw - ang.y) * yawAlpha;
      } else {
        const dampAlpha = Math.exp(-c.steerReleaseRate * dt);
        nextYawRate = Math.abs(ang.y) > 0.015 ? ang.y * dampAlpha : 0;
      }

      // 3. Track cleat lateral grip (surface-calibrated bite at low speed, subtle drift at boost speed)
      const speedRatio = Math.min(1, Math.abs(nextVFwd) / c.maxForwardSpeed);
      const grip = (c.lateralGripLow + (c.lateralGripHigh - c.lateralGripLow) * speedRatio) * surfGripMul;
      nextVLat = vLat * Math.exp(-grip * dt);
      if (Math.abs(nextVLat) < 0.01) nextVLat = 0;
    }

    // Disable nimble robot ledge-climbing so heavy tanks drive on drivable terrain, never up steep cliffs or props
    robot.maxClimbHeight = 0.24;
    if (robot.isClimbing) {
      robot.isClimbing = false;
    }

    // Reconstruct world XZ linear velocity + strict steep-slope & step-height barrier
    let outVx = dir.x * nextVFwd + rightX * nextVLat;
    let outVz = dir.z * nextVFwd + rightZ * nextVLat;

    const tnNow = robot.worldTerrainNormal;
    const physW = robotControl.world?.physicsWorld;
    const spdXZ = Math.hypot(outVx, outVz);

    // Block climbing steep embankments / rocks / crates (> ~25 deg slope or > 0.34m sudden rise ahead)
    if (!robot.isAirborne && physW?.sampleSurfaceBelow && spdXZ > 0.25) {
      const lookX = pos.x + (outVx / spdXZ) * 1.15;
      const lookZ = pos.z + (outVz / spdXZ) * 1.15;
      const ahead = physW.sampleSurfaceBelow(
        { x: lookX, y: pos.y + 2.8, z: lookZ },
        { castHeight: 0, maxDistance: 6.0, excludeRigidBody: rb }
      );
      if (ahead) {
        const rise = ahead.y - pos.y;
        const steepAhead = ahead.normal && ahead.normal.y < 0.90;
        if (rise > 0.34 || (steepAhead && rise > 0.12)) {
          outVx *= 0.12;
          outVz *= 0.12;
          nextVFwd *= 0.15;
        }
      }
    }

    if (!robot.isAirborne && tnNow && tnNow.y < 0.90) {
      // Standing on steep cliff/embankment (> ~25.8 deg): prevent uphill climb & slide smoothly downhill
      const nx = tnNow.x;
      const nz = tnNow.z;
      const nLen = Math.hypot(nx, nz) || 1;
      const uphillX = -nx / nLen;
      const uphillZ = -nz / nLen;
      const uphillDot = outVx * uphillX + outVz * uphillZ;
      if (uphillDot > 0) {
        outVx -= uphillX * uphillDot * 1.15;
        outVz -= uphillZ * uphillDot * 1.15;
      }
      const downPush = 5.5 * (1 - tnNow.y);
      outVx += (nx / nLen) * downPush * dt * 8;
      outVz += (nz / nLen) * downPush * dt * 8;
    }

    rb.setLinvel({ x: outVx, y: lin.y, z: outVz }, true);
    rb.setAngvel({ x: 0, y: nextYawRate, z: 0 }, true);

    // Track smoothed acceleration & centripetal forces for chassis suspension dynamics
    const rawLongAccel = (nextVFwd - s.prevForwardSpeed) / dt;
    s.longAccel += (rawLongAccel - s.longAccel) * (1 - Math.exp(-16.0 * dt));
    s.prevForwardSpeed = nextVFwd;
    s.forwardSpeed = nextVFwd;
    s.lateralSpeed = nextVLat;
    s.yawRate = nextYawRate;
    const rawLatAccel = nextVFwd * nextYawRate;
    s.latAccel += (rawLatAccel - s.latAccel) * (1 - Math.exp(-18.0 * dt));
    s.isBraking = isBraking;
    s.isBoosting = boostActive;

    const movingNow = Math.abs(forwardAxis) > 0.04 || Math.abs(steerAxis) > 0.04 || Math.hypot(outVx, outVz) > 0.35;
    s.isMoving = movingNow;
    if (movingNow !== robotControl.wasMoving) {
      robotControl.wasMoving = movingNow;
      eventBus?.emit('robot:moving', movingNow);
    }

    // Differential left/right tread velocities for roadwheel + tread visuals
    const steerTrackDiff = nextYawRate * c.trackHalfGauge;
    s.leftTrackSpeed = nextVFwd - steerTrackDiff;
    s.rightTrackSpeed = nextVFwd + steerTrackDiff;

    const { gear, targetRpm } = this._computeGearAndRpm(nextVFwd, boostActive, forwardAxis, isBraking);
    s.gear = gear;
    s.rpm += (targetRpm - s.rpm) * (1 - Math.exp(-8.5 * dt));

    // Preserve slope constraints from original engine tail
    if (robot.isAirborne) {
      rb.setEnabledRotations(false, true, false, true);
      if (robot.isOnSteepSlope) {
        const n = robot.steepNormal;
        const nLen = Math.hypot(n.x, n.z) || 1;
        const ix = -n.x / nLen;
        const iz = -n.z / nLen;
        const d = outVx * ix + outVz * iz;
        if (d > 0) {
          rb.setLinvel({ x: outVx - ix * d, y: lin.y, z: outVz - iz * d }, true);
        }
      }
    } else if (robot.isOnSteepSlope) {
      const n = robot.steepNormal;
      const nLen = Math.hypot(n.x, n.z) || 1;
      const ix = -n.x / nLen;
      const iz = -n.z / nLen;
      let vx = outVx;
      let vz = outVz;
      const d = vx * ix + vz * iz;
      if (d > 0) {
        vx -= ix * d;
        vz -= iz * d;
      }
      const sx = n.x / nLen;
      const sz = n.z / nLen;
      const slideMax = 4 * (1 - n.y);
      const u = vx * sx + vz * sz;
      if (u < slideMax) {
        const push = Math.min(slideMax, u + 15 * (1 - n.y) * dt) - u;
        vx += sx * push;
        vz += sz * push;
      }
      rb.setLinvel({ x: vx, y: lin.y, z: vz }, true);
      rb.setEnabledRotations(false, Math.abs(steerAxis) > 0.04, false, true);
      if (Math.abs(steerAxis) <= 0.04) rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
    } else {
      rb.setEnabledRotations(false, true, false, true);
      if (!robot.isClimbing) {
        const tn = robot.worldTerrainNormal;
        if (tn && tn.y > 0.25) {
          const cur = rb.linvel();
          const ny = Math.max(tn.y, 0.3);
          const projY = Math.max(-5, Math.min(5, -(tn.x * cur.x + tn.z * cur.z) / ny));
          rb.setLinvel({ x: cur.x, y: projY, z: cur.z }, true);
        }
      }
    }

    // Emit pooled tread dust / grass particles when driving at speed
    if (!robot.isAirborne && Math.abs(nextVFwd) > 2.2) {
      window.__wwt?.vfxPool?.emitTreadDustForTank?.(
        robotControl.world?.scene,
        pos,
        dir.x,
        dir.z,
        nextVFwd,
        this._surfaceIsGrass,
        boostActive,
        performance.now()
      );
    }

    // Solid Tank-to-Tank & AI collision separation + outer map containment
    const collidables = window.__wwtCollidableTanks;
    if (Array.isArray(collidables) && collidables.length > 0) {
      this._collision.resolvePlayerTankCollisions(rb, collidables, {
        playerRadius: 1.08,
        onCollide: impact => window.__wwt?.audio?.playTankCollide?.(impact)
      });
    }
    this._collision.enforceWorldBoundary(rb);

    // Feed live RPM, Gear & Boost telemetry into WebAudio engine synthesizer
    window.__wwt?.audio?.updateEngine?.(s, isMenu);

    this._publishGlobalTelemetry();
    return true;
  }

  /**
   * Apply real suspension chassis pitch (squat/dive), cornering roll, bump absorption,
   * and differential track speed feedback onto the visual rig each render frame.
   */
  stepSuspensionVisuals(robot, deltaTime) {
    if (!robot || !robot.model || robot.isJoyActive) return;
    const body = robot.model.body;
    if (!body || !body.userData) return;

    const dt = Math.min(0.05, Math.max(1e-4, deltaTime || 1 / 60));
    const s = this.state;
    const c = this.config;

    // Cache baseline transform if not captured yet
    if (body.userData.baseY === undefined) body.userData.baseY = body.position.y;
    if (body.userData.baseRotX === undefined) body.userData.baseRotX = body.rotation.x;
    if (body.userData.baseRotZ === undefined) body.userData.baseRotZ = body.rotation.z;

    // Pure chassis dynamics (squat/dive/roll); ground slope alignment is already handled smoothly on model.default
    const clampedLong = Math.max(-28, Math.min(28, s.longAccel));
    const targetPitch = Math.max(-c.maxSquatRad, Math.min(c.maxSquatRad, clampedLong * 0.0021));

    // Target cornering roll
    const clampedLat = Math.max(-26, Math.min(26, s.latAccel));
    const targetRoll = Math.max(-c.maxRollRad, Math.min(c.maxRollRad, clampedLat * 0.0026));

    // Bump / curb step impulse into vertical suspension spring
    const supY = sharedTrackSurfaceSolver.lastMetrics.supportY;
    if (Number.isFinite(supY) && s.lastSupportY !== null) {
      const dy = supY - s.lastSupportY;
      if (Math.abs(dy) > 0.002 && Math.abs(dy) < 0.35) {
        s.suspHeaveVel -= dy * 4.5;
      }
    }
    if (Number.isFinite(supY)) s.lastSupportY = supY;

    // Damped spring integrator for heave
    const springAcc = -c.suspensionStiffness * s.suspHeave - c.suspensionDamping * s.suspHeaveVel;
    s.suspHeaveVel += springAcc * dt;
    s.suspHeave = Math.max(-0.045, Math.min(0.045, s.suspHeave + s.suspHeaveVel * dt));

    const pitchAlpha = 1 - Math.exp(-9.5 * dt);
    const rollAlpha = 1 - Math.exp(-8.5 * dt);
    s.suspPitch += (targetPitch - s.suspPitch) * pitchAlpha;
    s.suspRoll += (targetRoll - s.suspRoll) * rollAlpha;

    // Only apply dynamic suspension when idle animation isn't actively tweening body
    if (!robot.isIdle && !body.userData.landingTween) {
      body.position.y = body.userData.baseY + s.suspHeave;
      body.rotation.x = body.userData.baseRotX + s.suspRoll;
      body.rotation.z = body.userData.baseRotZ + s.suspPitch;
    }

    // Feed real differential left/right track speeds into mechanic wheel/tread renderer
    const mech = robot.mechanic;
    if (mech && typeof mech.currentLeftSpeed === 'number') {
      const baseSpd = Math.max(1, robot.speed || 8.5);
      const trackGain = (mech.trackSpeed || 0.45) / baseSpd;
      const idleMag = Math.abs(s.leftTrackSpeed) + Math.abs(s.rightTrackSpeed);
      if (idleMag > 0.06) {
        // Note: sign matches negative local forward convention in mechanic.js (-o)
        mech.currentLeftSpeed = -s.leftTrackSpeed * trackGain;
        mech.currentRightSpeed = -s.rightTrackSpeed * trackGain;
      }
    }

    this._publishGlobalTelemetry();
  }

  triggerRecoilImpulse(strength = 1.0) {
    this.state.suspHeaveVel -= 0.38 * strength;
    this.state.suspPitch -= 0.028 * strength;
  }

  _publishGlobalTelemetry() {
    if (typeof window === 'undefined') return;
    const s = this.state;
    const surf = sharedTrackSurfaceSolver.lastMetrics;
    window.__wwtPhysicsState = {
      speedKmh: Math.round(Math.hypot(s.forwardSpeed, s.lateralSpeed) * 3.6),
      forwardSpeed: +s.forwardSpeed.toFixed(3),
      lateralSpeed: +s.lateralSpeed.toFixed(3),
      yawRate: +s.yawRate.toFixed(3),
      rpm: Math.round(s.rpm),
      gear: s.gear,
      throttle: +s.throttle.toFixed(3),
      steer: +s.steer.toFixed(3),
      isBraking: s.isBraking,
      isBoosting: s.isBoosting,
      boostEnergy: Math.round(s.boostEnergy),
      boostOverheated: s.boostOverheated,
      surfaceType: s.surfaceType,
      pitchDeg: +((s.suspPitch * 180) / Math.PI).toFixed(2),
      rollDeg: +((s.suspRoll * 180) / Math.PI).toFixed(2),
      leftTrackSpeed: +s.leftTrackSpeed.toFixed(3),
      rightTrackSpeed: +s.rightTrackSpeed.toFixed(3),
      surfaceCenterY: surf.centerY,
      surfaceSupportY: surf.supportY,
      surfaceAreaY: surf.areaY,
      surfaceMaxCornerY: surf.maxCornerY,
      surfaceCurbLift: +surf.curbLift.toFixed(4)
    };
  }
}

export const sharedVehiclePhysics = new TankVehiclePhysics();
if (typeof window !== 'undefined') {
  window.__wwtVehiclePhysics = sharedVehiclePhysics;
}
