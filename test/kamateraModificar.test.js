import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.CLIENT_ID = 'c';
process.env.API_SECRET = 's';
process.env.SERVER_ID = 'srv1';

const { modificar, apagadoPasoCpu } = await import('../src/controllers/kamatera.js');

/* Kamatera simulado: guarda los PUT que recibe y cuenta las consultas de estado (GET). */
let servidor;
let puts;
let consultasEstado;
beforeEach(() => {
    servidor = { power: 'on', cpu: '12T', ram: 16384, diskSizes: [300] };
    puts = [];
    consultasEstado = 0;
    globalThis.fetch = async (url, opts = {}) => {
        const u = String(url);
        const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
        if (u.endsWith('/authenticate')) return json({ authentication: 'tok' });
        if (opts.method === 'PUT') {
            const body = JSON.parse(opts.body);
            const ruta = u.split('/server/srv1/')[1];
            puts.push({ ruta, body });
            if (ruta === 'cpu') servidor.cpu = body.cpu;
            if (ruta === 'ram') servidor.ram = body.ram;
            if (ruta === 'disk') servidor.diskSizes = [body.size];
            return json({});
        }
        consultasEstado++;
        return json(servidor); // GET del estado
    };
});

/* ---------- modificar() ---------- */

test('modificar: consulta el estado antes de mandar nada', async () => {
    await modificar('procesador', '8T');
    assert.ok(consultasEstado >= 1);
});

test('modificar procesador: si ya tiene esa CPU, no manda el PUT', async () => {
    const r = await modificar('procesador', '12T');
    assert.deepEqual(r, { sinCambios: true });
    assert.deepEqual(puts, []);
});

test('modificar procesador: si es distinta, manda el PUT', async () => {
    const r = await modificar('procesador', '8T');
    assert.deepEqual(r, {});
    assert.deepEqual(puts, [{ ruta: 'cpu', body: { cpu: '8T' } }]);
});

test('modificar ram: ya configurada no manda nada; distinta sí', async () => {
    assert.deepEqual(await modificar('ram', 16384), { sinCambios: true });
    assert.deepEqual(puts, []);
    assert.deepEqual(await modificar('ram', 8192), {});
    assert.deepEqual(puts, [{ ruta: 'ram', body: { ram: 8192 } }]);
});

test('modificar disco: ya configurado no manda nada', async () => {
    const r = await modificar('disco', 300);
    assert.deepEqual(r, { sinCambios: true });
    assert.deepEqual(puts, []);
});

test('modificar disco: mayor sí lo manda; menor se rechaza sin llamar a Kamatera', async () => {
    assert.deepEqual(await modificar('disco', 500), {});
    assert.deepEqual(puts, [{ ruta: 'disk', body: { size: 500, index: 0, provision: 0 } }]);
    puts = [];
    const r = await modificar('disco', 250);
    assert.match(r.errors[0].info, /no se puede reducir/);
    assert.deepEqual(puts, []);
});

test('modificar: valor inválido no consulta el estado ni llama a Kamatera', async () => {
    const r = await modificar('ram', '999');
    assert.ok(r.errors);
    assert.equal(consultasEstado, 0);
    assert.deepEqual(puts, []);
});

/* ---------- apagadoPasoCpu() (paso 1 del botón Apagar) ---------- */

test('apagadoPasoCpu: si ya tiene esa CPU, avisa sinCambios y no manda el PUT', async () => {
    const r = await apagadoPasoCpu('12T');
    assert.equal(r.ok, true);
    assert.equal(r.sinCambios, true);
    assert.deepEqual(puts, []);
});

test('apagadoPasoCpu: si es distinta, la cambia como antes', async () => {
    const r = await apagadoPasoCpu('8T');
    assert.equal(r.ok, true);
    assert.equal(r.sinCambios, undefined);
    assert.deepEqual(puts, [{ ruta: 'cpu', body: { cpu: '8T' } }]);
});

test('apagadoPasoCpu: si falla la consulta de estado, devuelve ok:false (no revienta)', async () => {
    globalThis.fetch = async (url, opts = {}) => {
        const u = String(url);
        if (u.endsWith('/authenticate')) return new Response(JSON.stringify({ authentication: 'tok' }), { status: 200 });
        return new Response(JSON.stringify({ errors: [{ info: 'Servidor no encontrado' }] }), { status: 404 });
    };
    const r = await apagadoPasoCpu('8T');
    assert.equal(r.ok, false);
    assert.match(r.mensaje, /Servidor no encontrado/);
});
