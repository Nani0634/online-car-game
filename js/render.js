/*
 * render.js - everything that is drawn on the canvas.
 * World units: the road is 360 wide; the canvas is scaled to fit any screen.
 */
(function () {
  'use strict';

  var LANE_W = 120;
  var ROAD_W = LANE_W * 3;
  var SCENE_TILE = 960;                 // height of the repeating roadside picture

  var canvas, ctx;
  var view = { w: 480, h: 800, scale: 1, dpr: 1 };
  var scenery = null;                   // pre-rendered once per resize (much cheaper per frame)
  var images = {};

  var IMAGE_FILES = {
    player: 'cars/player', red: 'cars/enemy-red', purple: 'cars/enemy-purple', taxi: 'cars/enemy-taxi',
    green: 'cars/enemy-green', police: 'cars/enemy-police', truck: 'cars/enemy-truck',
    cone: 'images/cone', barrier: 'images/barrier', oil: 'images/oil', coin: 'images/coin', repair: 'images/repair'
  };

  Object.keys(IMAGE_FILES).forEach(function (key) {
    images[key] = new Image();
    images[key].src = 'assets/' + IMAGE_FILES[key] + '.svg';
  });

  function laneX(lane) {
    return view.w / 2 + (lane - 1) * LANE_W;
  }

  /** Deterministic pseudo random numbers, so scenery looks the same every frame. */
  function seeded(seed) {
    return function () {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
  }

  /** Draws buildings, palm-like trees and neon lamps for both sides of the road. */
  function buildScenery() {
    var k = view.scale * view.dpr;
    scenery = document.createElement('canvas');
    scenery.width = Math.ceil(view.w * k);
    scenery.height = Math.ceil(SCENE_TILE * k);
    var g = scenery.getContext('2d');
    g.scale(k, k);
    g.fillStyle = '#0a0d1c';
    g.fillRect(0, 0, view.w, SCENE_TILE);

    var side = (view.w - ROAD_W) / 2;
    var rand = seeded(42);
    var neon = ['#00e5ff', '#ff2e88', '#ffd93d', '#8f5bff'];

    [0, 1].forEach(function (s) {
      var left = s === 0 ? 0 : view.w - side;
      g.save();
      g.beginPath();
      g.rect(left, 0, side, SCENE_TILE);
      g.clip();

      // Rooftops seen from above, further from the road
      for (var x = 0; x < side - 56; x += 92) {
        var bx = s === 0 ? side - 130 - x : view.w - side + 62 + x;
        for (var y = 12; y < SCENE_TILE - 100; y += 160) {
          var bh = 100 + rand() * 40;
          var color = neon[Math.floor(rand() * neon.length)];
          g.fillStyle = '#151a33';
          g.fillRect(bx, y, 74, bh);
          g.strokeStyle = color;
          g.globalAlpha = 0.55;
          g.lineWidth = 2;
          g.strokeRect(bx + 3, y + 3, 68, bh - 6);
          g.globalAlpha = 0.8;
          g.fillStyle = color;
          for (var wy = y + 14; wy < y + bh - 14; wy += 16) {
            for (var wx = bx + 12; wx < bx + 62; wx += 14) {
              if (rand() > 0.68) { g.fillRect(wx, wy, 6, 6); }
            }
          }
          g.globalAlpha = 1;
        }
      }

      // Trees next to the road
      var treeX = s === 0 ? side - 32 : view.w - side + 32;
      for (var t = 60; t < SCENE_TILE; t += 120) {
        [['#0d3b33', 22], ['#12594a', 15], ['#1c8a6c', 7]].forEach(function (ring) {
          g.fillStyle = ring[0];
          g.beginPath();
          g.arc(treeX, t, ring[1], 0, Math.PI * 2);
          g.fill();
        });
      }

      // Lamp posts with a soft glow
      var lampX = s === 0 ? side - 14 : view.w - side + 14;
      for (var l = 0; l <= SCENE_TILE; l += 240) {
        var glow = g.createRadialGradient(lampX, l, 2, lampX, l, 48);
        var rgb = s === 0 ? '0,229,255' : '255,46,136';
        glow.addColorStop(0, 'rgba(' + rgb + ',0.75)');
        glow.addColorStop(1, 'rgba(' + rgb + ',0)');
        g.fillStyle = glow;
        g.fillRect(lampX - 48, l - 48, 96, 96);
        g.fillStyle = '#fff';
        g.fillRect(lampX - 3, l - 3, 6, 6);
      }
      g.restore();
    });
  }

  function resize() {
    var cssW = window.innerWidth;
    var cssH = window.innerHeight;
    view.dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.scale = Math.min(cssH / 800, cssW / 400);
    view.w = cssW / view.scale;
    view.h = cssH / view.scale;
    canvas.width = Math.round(cssW * view.dpr);
    canvas.height = Math.round(cssH * view.dpr);
    buildScenery();
  }

  function drawRoad(scroll) {
    var left = view.w / 2 - ROAD_W / 2;
    var tile = SCENE_TILE;
    var offset = scroll % tile;
    for (var y = offset - tile; y < view.h; y += tile) {
      ctx.drawImage(scenery, 0, y, view.w, tile + 1);
    }

    ctx.fillStyle = '#242738';
    ctx.fillRect(left, 0, ROAD_W, view.h);
    ctx.fillStyle = '#2a2e42';                       // worn tyre tracks
    for (var lane = 0; lane < 3; lane++) {
      ctx.fillRect(laneX(lane) - 36, 0, 16, view.h);
      ctx.fillRect(laneX(lane) + 20, 0, 16, view.h);
    }

    // Kerb blocks
    var k = scroll % 80;
    for (var ky = k - 80; ky < view.h; ky += 80) {
      ctx.fillStyle = '#ff2e88';
      ctx.fillRect(left - 10, ky, 10, 40);
      ctx.fillRect(left + ROAD_W, ky, 10, 40);
      ctx.fillStyle = '#e9ecff';
      ctx.fillRect(left - 10, ky + 40, 10, 40);
      ctx.fillRect(left + ROAD_W, ky + 40, 10, 40);
    }

    ctx.fillStyle = '#00e5ff';                       // neon edge lines
    ctx.fillRect(left + 5, 0, 4, view.h);
    ctx.fillRect(left + ROAD_W - 9, 0, 4, view.h);

    ctx.fillStyle = 'rgba(240,244,255,0.75)';        // lane markings
    var d = scroll % 90;
    for (var dy = d - 90; dy < view.h; dy += 90) {
      ctx.fillRect(left + LANE_W - 3, dy, 6, 46);
      ctx.fillRect(left + LANE_W * 2 - 3, dy, 6, 46);
    }
  }

  function drawSprite(name, x, y, w, h, angle) {
    var img = images[name];
    if (!img.complete || !img.naturalWidth) { return; }
    ctx.save();
    ctx.translate(x, y);
    if (angle) { ctx.rotate(angle); }
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  function drawShadow(x, y, w, h) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x - w / 2 + 6, y - h / 2 + 10, w - 4, h - 10);
  }

  function drawHeadlights(x, y) {
    var beam = ctx.createLinearGradient(0, y - 190, 0, y - 50);
    beam.addColorStop(0, 'rgba(255,246,196,0)');
    beam.addColorStop(1, 'rgba(255,246,196,0.22)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(x - 22, y - 50);
    ctx.lineTo(x - 52, y - 190);
    ctx.lineTo(x + 52, y - 190);
    ctx.lineTo(x + 22, y - 50);
    ctx.fill();
  }

  /**
   * Draws one frame.
   * scene = { scroll, entities, player, particles, speedRatio, shake, time }
   */
  function draw(scene) {
    var k = view.scale * view.dpr;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    if (scene.shake > 0) {
      ctx.translate((Math.random() - 0.5) * scene.shake, (Math.random() - 0.5) * scene.shake);
    }
    drawRoad(scene.scroll);

    scene.entities.forEach(function (e) {
      var x = laneX(e.lane);
      if (e.kind === 'coin') {
        var squash = Math.abs(Math.cos(scene.time * 4 + e.phase));     // spinning coin
        drawSprite('coin', x, e.y, Math.max(6, e.w * squash), e.h);
      } else if (e.kind === 'repair') {
        var pulse = 1 + Math.sin(scene.time * 6) * 0.1;
        drawSprite('repair', x, e.y, e.w * pulse, e.h * pulse);
      } else {
        if (e.kind === 'car') { drawShadow(x, e.y, e.w, e.h); }
        drawSprite(e.sprite, x, e.y, e.w, e.h);
      }
    });

    var p = scene.player;
    var blink = p.invulnerable > 0 && Math.floor(scene.time * 12) % 2 === 0;
    drawHeadlights(p.x, p.y);
    if (!blink) {
      drawShadow(p.x, p.y, p.w, p.h);
      if (p.boost) {                                                   // exhaust flames
        var flame = 16 + Math.random() * 18;
        [-13, 13].forEach(function (dx) {
          ctx.fillStyle = '#ff8a1f';
          ctx.beginPath();
          ctx.moveTo(p.x + dx - 6, p.y + p.h / 2 - 4);
          ctx.lineTo(p.x + dx, p.y + p.h / 2 + flame);
          ctx.lineTo(p.x + dx + 6, p.y + p.h / 2 - 4);
          ctx.fill();
          ctx.fillStyle = '#7df3ff';
          ctx.fillRect(p.x + dx - 2, p.y + p.h / 2 - 4, 4, flame * 0.45);
        });
      }
      drawSprite('player', p.x, p.y, p.w, p.h, p.tilt);
    }

    scene.particles.forEach(function (q) {
      ctx.globalAlpha = Math.max(0, q.life / q.max);
      if (q.text) {
        ctx.fillStyle = q.color;
        ctx.font = 'italic bold 24px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(q.text, q.x, q.y);
      } else {
        ctx.fillStyle = q.color;
        ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
      }
    });
    ctx.globalAlpha = 1;

    if (scene.speedRatio > 0.55) {                                     // speed streaks
      ctx.fillStyle = 'rgba(180,230,255,' + (scene.speedRatio - 0.55) * 0.7 + ')';
      for (var i = 0; i < 16; i++) {
        var sx = (i * 137.5) % view.w;
        var sy = (i * 211 + scene.scroll * 1.8) % (view.h + 140) - 140;
        ctx.fillRect(sx, sy, 2, 80);
      }
    }
  }

  window.Renderer = {
    LANE_W: LANE_W,
    view: view,
    laneX: laneX,
    init: function (el) {
      canvas = el;
      ctx = canvas.getContext('2d', { alpha: false });
      resize();
    },
    resize: resize,
    draw: draw
  };
}());
