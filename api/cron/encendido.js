import { pwr, statusServer } from "../../src/controllers/kamatera.js";
import { registrar } from "../../src/tareas/registro.js";
import { requireAuth } from "../../src/auth.js";

/* Encendido automático (lo llama cron-job.org con el header `token`).
   Si el servidor ya estaba encendido (alguien lo prendió antes) es un éxito: no manda nada y responde 200.
   Responde 502 solo si Kamatera falla, para que cron-job.org lo marque como fallido. */
export default async function handler(req, res) {
    if (!requireAuth(req, res, { soloToken: true })) return;

    const ahora = () => new Date().toISOString();
    const yaEncendido = async () => {
        await registrar('ENC. AUTO.', 0, 0, 'El servidor ya estaba encendido.', '', '');
        return res.status(200).json({ ok: true, accion: 'nada', mensaje: 'El servidor ya estaba encendido.', timestamp: ahora() });
    };

    try {
        // Si no se puede leer el estado se intenta encender igual.
        const srv = await statusServer().catch(() => null);
        if (srv?.power === 'on') return await yaEncendido();

        const data = await pwr('on');
        // Por si se encendió entre la consulta y la orden.
        if (data.errors && /already powered on/i.test(data.errors[0].info)) return await yaEncendido();

        const mensaje = data.errors ? data.errors[0].info : 'OK';
        await registrar('ENC. AUTO.', 0, 0, mensaje, '', '');
        return res.status(data.errors ? 502 : 200).json({ ok: !data.errors, accion: 'encender', mensaje, timestamp: ahora() });
    } catch (error) {
        console.error('Error en cron encendido:', error.message);
        await registrar('ENC. AUTO.', 0, 0, `Error: ${error.message}`, '', '');
        return res.status(502).json({ ok: false, mensaje: error.message, timestamp: ahora() });
    }
}
