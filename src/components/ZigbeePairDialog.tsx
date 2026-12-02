import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, Radio, TriangleAlert } from "lucide-react";
import Dialog from "./Dialog";
import Button from "./button";
import * as api from "../lib/api";

interface ZigbeePairDialogProps {
    open?: boolean
    onOpenChange(): void
    /** Слой поверх других диалогов (настройки = 20). */
    z?: number
}

const STATUS_TEXT: Record<api.Zigbee.Candidate["status"], string> = {
    joined: "подключается…",
    interviewing: "опрашивается…",
    ready: "найдено",
    failed: "ошибка опроса",
};

function errorText(err: unknown): string {
    if (!(err instanceof Error)) return "Неизвестная ошибка";
    const match = err.message.match(/^API Error \d+: (.*)$/s);
    if (match) {
        try {
            const body = JSON.parse(match[1]);
            if (body?.detail) return String(body.detail);
        } catch { /* не JSON */ }
        return match[1];
    }
    return err.message === "Failed to fetch" ? "Нет связи с бэкендом" : err.message;
}

function deviceTitle(d: api.Zigbee.Device | api.Zigbee.Remote): string {
    const model = [d.vendor, d.model].filter(Boolean).join(" ");
    return model || d.friendly_name || d.ieee_address;
}

function ZigbeePairDialog({ open = false, onOpenChange, z = 30 }: ZigbeePairDialogProps) {
    const [status, setStatus] = useState<api.Zigbee.Status | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [justPaired, setJustPaired] = useState<api.Zigbee.Remote | null>(null);
    const sessionStarted = useRef<number | null>(null);

    const refresh = useCallback(async () => {
        try {
            const s = await api.getZigbeeStatus();
            setStatus(s);
            // Пульт сохранён в текущей сессии сопряжения — показываем успех.
            if (
                sessionStarted.current !== null &&
                s.remote?.paired_at &&
                s.remote.paired_at * 1000 >= sessionStarted.current
            ) {
                setJustPaired(s.remote);
                sessionStarted.current = null;
            }
        } catch (err) {
            setError(errorText(err));
        }
    }, []);

    useEffect(() => {
        if (!open) return;
        setError(null);
        setJustPaired(null);
        refresh();
        const timer = setInterval(refresh, 1000);
        return () => clearInterval(timer);
    }, [open, refresh]);

    const run = async (fn: () => Promise<api.Zigbee.Status>) => {
        setBusy(true);
        setError(null);
        try {
            setStatus(await fn());
        } catch (err) {
            setError(errorText(err));
        } finally {
            setBusy(false);
        }
    };

    const handleStart = () => {
        setJustPaired(null);
        sessionStarted.current = Date.now() - 2000;
        run(() => api.startZigbeePairing());
    };

    const handleStop = () => {
        sessionStarted.current = null;
        run(() => api.stopZigbeePairing());
    };

    const handleClose = () => {
        // Не оставляем сеть открытой, если диалог закрыли посреди поиска.
        if (status?.pairing.active) {
            api.stopZigbeePairing().catch(() => undefined);
        }
        sessionStarted.current = null;
        onOpenChange();
    };

    const bridgeOnline = status?.bridge_state === "online";
    const pairing = status?.pairing.active ?? false;
    const remaining = status?.pairing.remaining ?? 0;
    const candidates = status?.pairing.candidates ?? [];

    return (
        <Dialog
            z={z}
            onOpenChange={handleClose}
            open={open}
            className="p-6 top-[12vh] bottom-[12vh] left-[22vw] right-[22vw] text-white"
        >
            <p className="text-2xl font-bold">Привязка Zigbee-пульта</p>
            <div className="border border-white/18 my-3" />

            <div className="flex-1 overflow-y-auto flex flex-col gap-4 pr-2">
                {/* ---- состояние zigbee2mqtt ---- */}
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-white/60">
                    <span>
                        zigbee2mqtt:{" "}
                        <span className={bridgeOnline ? "text-green-500" : "text-red-500"}>
                            {status === null ? "…" : bridgeOnline ? "работает" : "не запущен"}
                        </span>
                    </span>
                    {status?.coordinator.adapter && (
                        <span>Адаптер: {status.coordinator.adapter}{status.coordinator.port ? ` (${status.coordinator.port})` : ""}</span>
                    )}
                    {status?.z2m_version && <span>Версия: {status.z2m_version}</span>}
                </div>

                {status && !status.mqtt_connected && (
                    <Notice tone="error">Бэкенд не подключён к MQTT-брокеру (служба mosquitto).</Notice>
                )}
                {status && status.mqtt_connected && !bridgeOnline && (
                    <Notice tone="error">
                        zigbee2mqtt не запущен или не видит Zigbee-адаптер. Проверьте, что донгл
                        вставлен, и посмотрите лог C:\CryoMachine\logs\CryoZigbee2Mqtt.err.log.
                        Страница обновится сама, когда zigbee2mqtt поднимется.
                    </Notice>
                )}
                {error && <Notice tone="error">{error}</Notice>}
                {status?.pairing.error && <Notice tone="error">{status.pairing.error}</Notice>}

                {/* ---- успешно привязан ---- */}
                {justPaired && !pairing && (
                    <div className="flex items-center gap-4 rounded-xl border border-green-600/50 bg-green-800/20 p-4">
                        <CheckCircle2 className="size-12 text-green-500 shrink-0" />
                        <div>
                            <p className="text-xl font-bold">Пульт привязан</p>
                            <p className="text-white/70">{deviceTitle(justPaired)} · {justPaired.ieee_address}</p>
                            <p className="text-white/50 text-sm mt-1">Теперь установка принимает команды только с этого пульта.</p>
                        </div>
                    </div>
                )}

                {/* ---- текущий пульт ---- */}
                {status?.remote && !pairing && !justPaired && (
                    <div className="rounded-xl border border-white/18 bg-white/10 p-4">
                        <p className="text-white/60 text-sm">Привязанный пульт</p>
                        <p className="text-xl font-bold">{deviceTitle(status.remote)}</p>
                        <p className="text-white/50 text-sm">{status.remote.ieee_address}</p>
                    </div>
                )}

                {/* ---- идёт поиск ---- */}
                {pairing && (
                    <div className="rounded-xl border border-blue-600/50 bg-blue-800/20 p-4 flex flex-col gap-3">
                        <div className="flex items-center gap-3">
                            <Radio className="size-6 text-blue-400 animate-pulse" />
                            <p className="text-lg">Ищу пульт… осталось {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</p>
                        </div>
                        {candidates.length === 0 ? (
                            <p className="text-white/50">Пока ничего не найдено.</p>
                        ) : (
                            <ul className="flex flex-col gap-2">
                                {candidates.map((c) => (
                                    <li key={c.ieee_address} className="flex items-center justify-between gap-3 rounded-lg bg-white/10 px-3 py-2">
                                        <div>
                                            <p className="font-medium">{deviceTitle(c)}</p>
                                            <p className="text-white/50 text-sm">{c.ieee_address}</p>
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <span className={c.status === "failed" ? "text-red-500" : c.status === "ready" ? "text-green-500" : "text-white/60"}>
                                                {c.status !== "ready" && c.status !== "failed" && <Loader2 className="inline size-4 animate-spin mr-1" />}
                                                {STATUS_TEXT[c.status]}
                                            </span>
                                            <Button variant="primary" disabled={busy} onClick={() => run(() => api.setZigbeeRemote(c.ieee_address))}>
                                                Это пульт
                                            </Button>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}
                {/* ---- инструкция ---- */}
                {(pairing || (!status?.remote && !justPaired)) && (
                    <ol className="flex flex-col gap-3 text-lg">
                        <Step n={1} active={!pairing}>Нажмите «Начать поиск» — сеть Zigbee откроется для новых устройств.</Step>
                        <Step n={2} active={pairing}>
                            Поднесите пульт к установке и <b>зажмите кнопку на 5–10 секунд</b>,
                            пока индикатор на пульте не начнёт мигать.
                        </Step>
                        <Step n={3} active={pairing}>
                            Отпустите кнопку и подождите. Если пульт уже был подключён раньше,
                            просто нажмите на нём любую кнопку.
                        </Step>
                        <Step n={4} active={false}>Найденное устройство сохранится как пульт этой установки автоматически.</Step>
                    </ol>
                )}

            </div>

            <div className="border border-white/18 my-3" />
            <div className="flex justify-between gap-4">
                <div>
                    {status?.remote && !pairing && (
                        <Button variant="destructive" disabled={busy} onClick={() => { setJustPaired(null); run(() => api.unbindZigbeeRemote()); }}>
                            Отвязать пульт
                        </Button>
                    )}
                </div>
                <div className="flex gap-4">
                    {pairing ? (
                        <Button variant="destructive" disabled={busy} onClick={handleStop}>
                            Остановить поиск
                        </Button>
                    ) : (
                        <Button variant="primary" disabled={busy || !bridgeOnline} onClick={handleStart}>
                            {busy ? <Loader2 className="size-4 animate-spin" /> : status?.remote || justPaired ? "Привязать другой пульт" : "Начать поиск"}
                        </Button>
                    )}
                    <Button onClick={handleClose}>{justPaired ? "Готово" : "Закрыть"}</Button>
                </div>
            </div>
        </Dialog>
    );
}

function Step({ n, active, children }: { n: number; active: boolean; children: ReactNode }) {
    return (
        <li className={`flex gap-3 ${active ? "text-white" : "text-white/50"}`}>
            <span className={`flex items-center justify-center shrink-0 size-8 rounded-full border ${active ? "border-blue-500 text-blue-400" : "border-white/30"}`}>
                {n}
            </span>
            <span className="pt-0.5">{children}</span>
        </li>
    );
}

function Notice({ tone, children }: { tone: "error"; children: ReactNode }) {
    return (
        <div className={`flex gap-3 items-start rounded-lg px-4 py-3 border ${tone === "error" ? "border-red-600/50 bg-red-800/20 text-red-300" : ""}`}>
            <TriangleAlert className="size-5 shrink-0 mt-0.5" />
            <div>{children}</div>
        </div>
    );
}

export default ZigbeePairDialog;
