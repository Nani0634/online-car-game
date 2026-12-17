/*
 * leaderboard.js - top 10 scores per game mode.
 *
 * By default scores are stored in this browser's Local Storage (a LOCAL leaderboard).
 * To use an online leaderboard, set API_URL to your endpoint:
 *   GET  API_URL?mode=endless  -> [{ "name", "score", "distance", "mode", "date" }, ...]
 *   POST API_URL  (JSON body with the same fields)
 * If the server cannot be reached the game falls back to the local board and says so.
 */
(function () {
  'use strict';

  var API_URL = '';                       // e.g. 'https://example.com/api/scores'
  var KEY = 'usr.leaderboard';
  var LIMIT = 10;
  var memory = null;                      // used if Local Storage is blocked

  /** Safe Local Storage wrapper, shared with game.js. */
  var Store = {
    get: function (key, fallback) {
      try {
        var raw = window.localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (e) {
        return fallback;
      }
    },
    set: function (key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch (e) { /* storage full or blocked: keep playing without saving */ }
    }
  };

  function readLocal() {
    var list = Store.get(KEY, memory || []);
    return Array.isArray(list) ? list : [];
  }

  function topTen(list, mode) {
    return list
      .filter(function (e) { return e && e.mode === mode && isFinite(e.score); })
      .sort(function (a, b) { return b.score - a.score; })
      .slice(0, LIMIT);
  }

  function addLocal(entry) {
    var all = readLocal().concat([entry]);
    var trimmed = [];
    ['endless', 'time', 'survival'].forEach(function (mode) {
      trimmed = trimmed.concat(topTen(all, mode));
    });
    memory = trimmed;
    Store.set(KEY, trimmed);
  }

  window.Store = Store;
  window.Leaderboard = {
    cleanName: function (name) {
      return $.trim(String(name || '')).slice(0, 12) || 'Racer';
    },

    /** Saves locally always, and also sends to the server when one is configured. */
    submit: function (entry) {
      addLocal(entry);
      if (!API_URL) { return $.Deferred().resolve().promise(); }
      return $.ajax({
        url: API_URL,
        method: 'POST',
        contentType: 'application/json',
        data: JSON.stringify(entry),
        timeout: 5000
      });
    },

    /** Resolves with { entries: [...], source: 'description shown to the player' }. */
    fetch: function (mode) {
      var result = $.Deferred();
      function local(note) {
        result.resolve({ entries: topTen(readLocal(), mode), source: note });
      }
      if (!API_URL) {
        local('Local leaderboard: scores saved on this device only');
      } else {
        $.ajax({ url: API_URL, data: { mode: mode }, dataType: 'json', timeout: 5000 })
          .done(function (data) {
            if (Array.isArray(data)) {
              result.resolve({ entries: topTen(data, mode), source: 'Online leaderboard' });
            } else {
              local('Server reply not understood. Showing LOCAL scores');
            }
          })
          .fail(function () { local('Server unreachable. Showing LOCAL scores'); });
      }
      return result.promise();
    },

    reset: function () {
      memory = [];
      Store.set(KEY, []);
    },

    /** Draws the table. Names are inserted with .text() so they can never inject HTML. */
    render: function (mode) {
      var $body = $('#board-body').empty();
      this.fetch(mode).done(function (result) {
        if (!$('.tab[data-mode="' + mode + '"]').hasClass('selected')) { return; } // tab changed
        $('#board-source').text(result.source);
        $body.empty();
        if (!result.entries.length) {
          $body.append($('<tr>').append($('<td colspan="4">').text('No scores yet. Be the first!')));
          return;
        }
        $.each(result.entries, function (i, e) {
          $body.append($('<tr>').append(
            $('<td>').text(i + 1),
            $('<td>').text(e.name),
            $('<td>').text(Math.floor(e.score)),
            $('<td>').text(Math.floor(e.distance || 0) + ' m')
          ));
        });
      });
    }
  };
}());
