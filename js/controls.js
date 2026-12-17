/*
 * controls.js - turns keyboard, touch buttons and swipes into game actions.
 * The game reads Controls.held (for up/down) and registers handlers for one-off actions.
 */
(function () {
  'use strict';

  var KEYS = {
    ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
    KeyA: 'left', KeyD: 'right', KeyW: 'up', KeyS: 'down',
    KeyP: 'pause', Escape: 'pause', KeyM: 'mute'
  };
  var held = { up: false, down: false };
  var handlers = {};

  function emit(name) {
    if (handlers[name]) { handlers[name](); }
  }

  function press(action) {
    if (action === 'up' || action === 'down') {
      held[action] = true;
    } else {
      emit(action);
    }
  }

  function release(action) {
    if (action === 'up' || action === 'down') { held[action] = false; }
  }

  function releaseAll() {
    held.up = held.down = false;
    $('.touch-btn').removeClass('pressed');
  }

  $(function () {
    $(document)
      .on('keydown', function (e) {
        var code = e.originalEvent.code;
        if ($(e.target).is('input[type=text], select')) {
          if (code === 'Escape') { e.target.blur(); }
          return;
        }
        var action = KEYS[code];
        if (!action || e.ctrlKey || e.metaKey || e.altKey) { return; }
        e.preventDefault();                       // stop arrow keys scrolling the page
        if (!e.originalEvent.repeat) { press(action); }
      })
      .on('keyup', function (e) {
        release(KEYS[e.originalEvent.code]);
      });

    $('.touch-btn')
      .on('pointerdown', function (e) {
        e.preventDefault();
        $(this).addClass('pressed');
        press($(this).data('action'));
      })
      .on('pointerup pointercancel pointerleave', function () {
        $(this).removeClass('pressed');
        release($(this).data('action'));
      })
      .on('contextmenu', function (e) { e.preventDefault(); });

    // Swipe left / right on the road to change lane
    var startX = null;
    $('#game-canvas')
      .on('pointerdown', function (e) { startX = e.originalEvent.clientX; })
      .on('pointerup', function (e) {
        if (startX === null) { return; }
        var dx = e.originalEvent.clientX - startX;
        startX = null;
        if (Math.abs(dx) > 30) { emit(dx < 0 ? 'left' : 'right'); }
      });

    $(window).on('blur', releaseAll);
  });

  window.Controls = {
    held: held,
    on: function (name, fn) { handlers[name] = fn; },
    releaseAll: releaseAll
  };
}());
