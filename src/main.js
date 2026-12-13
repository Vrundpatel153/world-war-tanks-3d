/**
 * World War Tanks 3D — Production ES Module Entrypoint
 * Bootstraps settings, audio synth, VFX pools, collision solver, engine facade,
 * separate Goal-5 game modes, mobile controls, P2P multiplayer, and unified HUD.
 */

import { SettingsStore } from './core/settings-store.js';
import { EngineBridge } from './core/engine-bridge.js';
import { StylizedFoliageManager } from './world/stylized-foliage.js';
import { TankAudioEngine } from './audio/tank-audio.js';
import { PooledVfxManager } from './world/vfx-pool.js';
import { CollisionSystem } from './world/collision-utils.js';
import './world/surface-sampler.js';
import './world/vehicle-physics.js';
import { MobileInputController } from './input/mobile-controls.js';
import { AimDpadController } from './input/aim-dpad.js';
import { P2PNetworkManager } from './net/p2p-network.js';
import { CareerTracker } from './game/game-modes.js';
import { CrazeFeaturesController } from './game/craze-arena.js';
import { EquipmentManager } from './game/equipment-manager.js';
import { MultiplayerArena } from './net/multiplayer-arena.js';
import { SoloGrasslandPatrol } from './world/solo-grassland-patrol.js';
import { ChatController } from './ui/chat-controller.js';
import { HudController } from './ui/hud-controller.js';
import { MenuController } from './ui/menu-controller.js';

function bootstrap() {
  const settings = new SettingsStore();
  const foliage = new StylizedFoliageManager();
  const bridge = new EngineBridge(settings, foliage);
  const audio = new TankAudioEngine(settings);
  const vfxPool = new PooledVfxManager();
  const collision = new CollisionSystem();
  const career = new CareerTracker();

  const mobile = new MobileInputController(bridge, settings);
  const aimDpad = new AimDpadController(bridge);
  const p2pNetwork = new P2PNetworkManager();
  const craze = new CrazeFeaturesController(bridge, p2pNetwork, career);
  const equipment = new EquipmentManager(bridge);

  const mpArena = new MultiplayerArena(p2pNetwork, bridge, { vfxPool, collision, craze, career });
  const chat = new ChatController(bridge, p2pNetwork);
  const soloPatrol = new SoloGrasslandPatrol(bridge, mpArena, chat, { vfxPool, collision, craze, career });
  const hud = new HudController(bridge, settings, { mpArena, soloPatrol });
  const menus = new MenuController(bridge, settings, mobile, p2pNetwork, mpArena, soloPatrol, craze, career);

  craze.mount({
    onRematch: () => {
      if (mpArena.isMultiplayer) {
        if (p2pNetwork.role === 'host') p2pNetwork.startMatch();
      } else {
        soloPatrol.restartMatch();
      }
    },
    onBarrelSplash: (boomPos, radius, dmg) => {
      if (mpArena.isMultiplayer) {
        mpArena.applyBarrelSplashDamage(boomPos, radius, dmg);
      } else {
        soloPatrol.applyBarrelSplashDamage(boomPos, radius, dmg);
      }
    }
  });

  mobile.mount();
  aimDpad.mount();
  mpArena.mount();
  chat.mount();
  soloPatrol.mount();
  equipment.mount();
  menus.mount();
  hud.start();
  bridge.startBootWatch(progress => menus.updateBootProgress(progress));

  window.__wwt = {
    settings,
    foliage,
    bridge,
    audio,
    vfxPool,
    collision,
    career,
    craze,
    equipment,
    mobile,
    aimDpad,
    p2pNetwork,
    mpArena,
    soloPatrol,
    chat,
    hud,
    menus
  };

  window.startGameFromMenu = () => bridge.startGame();
  window.openGameMenu = () => bridge.openMenu();
  window.deployToMap = mapId => menus.deployToMap(mapId);
  window.openMapSelection = () => menus.openMapSelection();
  window.closeMapSelection = () => menus.closeMapSelection();
  window.handlePlayAction = () => menus.handlePlayAction();
  window.selectComingSoonMap = name => menus.showComingSoonToast(name);
  window.openMenuModal = id => menus.openModal(id);
  window.closeMenuModal = id => menus.closeModal(id);
  window.switchSettingsTab = id => menus.switchSettingsTab(id);
  window.applyPreset = preset => settings.applyPreset(preset);
  window.setResolutionScale = scale => settings.update({ renderScale: scale, preset: 'custom' });
  window.setFoliageDensity = level => settings.update({ foliageDensity: level, preset: 'custom' });
  window.setChromaticAberration = val => settings.update({ chromaticAberration: val, preset: 'custom' });
  window.toggleFpsCounter = enable => settings.update({ showFps: enable });
  window.setMouseSensitivity = val => settings.update({ mouseSens: val });
  window.setInvertPitch = inv => settings.update({ invertY: inv });
  window.setAudioMuted = muted => settings.update({ audioMuted: muted });
  window.toggleMenuAudio = () => settings.update({ audioMuted: !settings.state.audioMuted });
  window.setMasterVolume = val => settings.update({ masterVolume: parseInt(val, 10) });
  window.setVisualStyle = style => settings.update({ shadingStyle: style });
  window.toggleFullscreen = () => menus.toggleFullscreen();
  window.setMobileDriveMode = mode => mobile.setMode(mode);
  window.syncMobileLayoutState = () => mobile.syncLayout();
  window.triggerTankFire = () => bridge.fireCannon();
  window.applyAllSettings = () => bridge.applySettings();
  window.safeRequestPointerLock = () => bridge.requestPointerLock();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
