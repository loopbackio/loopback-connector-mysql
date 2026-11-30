'use strict';

require('./init');
const assert = require('assert');
const {DataSource} = require('loopback-datasource-juggler');
const mysqlConnector = require('../');

describe('connection errors', function() {
  this.timeout(5000);

  it('should keep a queued query usable after a fatal connection error', async function() {
    const ds = new DataSource(mysqlConnector, global.getConfig({
      connectionLimit: 1,
      createDatabase: false,
    }));

    function query(sql) {
      return new Promise((resolve, reject) => {
        ds.connector.execute(sql, [], {}, (err, rows) => {
          if (err) return reject(err);
          resolve(rows);
        });
      });
    }

    try {
      await ds.connect();
      const pool = ds.connector.client;
      let connection;
      pool.on('acquire', conn => { connection = conn; });

      await query('SELECT 1');

      const queued = new Promise(resolve => pool.once('enqueue', resolve));
      const running = query('SELECT SLEEP(10)');
      const waiting = query('SELECT 42 AS answer');
      const results = Promise.allSettled([running, waiting]);

      await queued;
      await new Promise(resolve => setImmediate(resolve));
      const reset = new Error('Simulated connection reset');
      reset.code = 'ECONNRESET';
      connection.stream.emit('error', reset);

      const [interrupted, next] = await results;
      assert.strictEqual(interrupted.status, 'rejected');
      assert.strictEqual(interrupted.reason.code, 'ECONNRESET');
      assert.strictEqual(next.status, 'fulfilled',
        next.reason && next.reason.message);
      assert.strictEqual(next.value[0].answer, 42);

      const recovered = await query('SELECT 43 AS answer');
      assert.strictEqual(recovered[0].answer, 43);
    } finally {
      await ds.disconnect();
    }
  });

  it('should reuse a connection after a nonfatal SQL error', async function() {
    const ds = new DataSource(mysqlConnector, global.getConfig({
      connectionLimit: 1,
      createDatabase: false,
    }));

    function query(sql) {
      return new Promise((resolve, reject) => {
        ds.connector.execute(sql, [], {}, (err, rows) => {
          if (err) return reject(err);
          resolve(rows);
        });
      });
    }

    try {
      await ds.connect();
      const [before] = await query('SELECT CONNECTION_ID() AS id');

      const results = await Promise.allSettled([
        query('SELEC 1'),
        query('SELECT CONNECTION_ID() AS id, 42 AS answer'),
      ]);

      const [invalid, waiting] = results;
      assert.strictEqual(invalid.status, 'rejected');
      assert.strictEqual(invalid.reason.code, 'ER_PARSE_ERROR');
      assert.notStrictEqual(invalid.reason.fatal, true);
      assert.strictEqual(waiting.status, 'fulfilled',
        waiting.reason && waiting.reason.message);
      assert.strictEqual(waiting.value[0].answer, 42);
      assert.strictEqual(waiting.value[0].id, before.id);
    } finally {
      await ds.disconnect();
    }
  });
});
