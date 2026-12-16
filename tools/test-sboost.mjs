import assert from 'node:assert/strict';
import test from 'node:test';
import { SBoostClient, REGIONS, sboostLive, addSeries } from '../public/js/sboost.js';

test('S-Boost uses reported direction, preserves zeroes and leaves unknown metrics blank', () => {
  const { metrics } = sboostLive(
    { pac: '2100', pvIV: [{ vpv: 310, ipv: 6.7 }] },
    { status: 2, pac: 450, vip: [{ volt: 220 }] },
    { totalPower: 2000 },
    { status: 2, power: 350, current: 7, voltage: 50, soc: 0 },
  );
  assert.equal(metrics.pvPower, 2100);
  assert.equal(metrics.gridPower, -450);
  assert.equal(metrics.gridVoltage, 220);
  assert.equal(metrics.batterySoc, 0);
  assert.equal(metrics.batteryPower, -350);
  assert.equal(metrics.dischargeCurrent, 7);
  assert.equal(metrics.outputVoltage, null);
  const charged = sboostLive({}, { vip: [{ volt: 0 }] }, {}, { status: 1, power: -200 });
  assert.equal(charged.metrics.batteryPower, 200);
  assert.equal(charged.metrics.gridVoltage, 0);
  assert.equal(charged.metrics.loadPower, null);
  assert.throws(() => sboostLive({}, {}, {}, {}), /No S-Boost readings/);
});

test('S-Boost chart columns merge by time and exclude grid exports from imports', () => {
  const points = new Map();
  const date = '2026-06-15';
  addSeries(points, date, 'pv', [
    { unit: 'kW', records: [{ time: '12:00', value: 1.5 }, { time: '12:05', value: 0 }] },
    { unit: 'W', records: [{ time: '2026-06-15 12:00:00', value: 20 }] },
  ]);
  addSeries(points, date, 'grid', [{ records: [
    { time: '12:05', value: -100 }, { time: '12:00', value: null },
    { time: '2026-06-16 00:00:00', value: 130 }, { time: 'bad', value: 20 },
  ] }]);
  assert.deepEqual([...points.values()].map(({ t, pv, grid }) => [t, pv, grid]), [
    ['2026-06-15T12:00:00', 1520, null], ['2026-06-15T12:05:00', 0, 0],
  ]);
});

test('S-Boost limits login destinations and discovers serials across plant pages', async () => {
  assert.throws(() => new SBoostClient({ api: 'https://example.org' }), /region/);
  const client = new SBoostClient({ api: REGIONS.Asia });
  client.get = async (path, params) => {
    if (path === 'plants') return { total: 2, infos: [{ id: params.page, name: 'Site ' + params.page }] };
    assert.equal(path, 'plant/' + params.stationId + '/inverters');
    return { total: 1, infos: [{ sn: 'INV-' + params.stationId }] };
  };
  const devices = await client.listDevices();
  assert.deepEqual(devices.map((d) => [d.sn, d.alias]), [['INV-1', 'Site 1'], ['INV-2', 'Site 2']]);
});

test('a missing S-Boost channel leaves other readings usable, but an expired login requires attention', async () => {
  const client = new SBoostClient({ api: REGIONS.Europe });
  client.get = async (path) => {
    if (path.includes('battery')) throw new Error('No battery');
    return { pac: 410 };
  };
  const live = await client.liveData({ sn: 'test' });
  assert.equal(live.metrics.pvPower, 410);
  assert.equal(live.metrics.batterySoc, null);
  assert.equal(live.partial, true);
  client.get = async () => { throw Object.assign(new Error('Session expired'), { kind: 'auth' }); };
  await assert.rejects(client.liveData({ sn: 'test' }), /Session expired/);
});
