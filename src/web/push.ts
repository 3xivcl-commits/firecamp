import { api } from "./api.ts";

export type PushState = "on" | "off" | "denied" | "install" | "none";

const iphone = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export const startWorker = () => { if (supported) navigator.serviceWorker.register("/sw.js").catch(console.error); };

export async function pushState(): Promise<PushState> {
  // Sur iPhone, Apple n'autorise les notifications que pour un site ajouté à l'écran d'accueil.
  if (!supported) return iphone ? "install" : "none";
  if (Notification.permission === "denied") return "denied";
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

export async function enablePush() {
  if ((await Notification.requestPermission()) !== "granted") return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: await api<string>("GET", "/push/key") });
  try { await api("POST", "/push", { endpoint: sub.endpoint }); } catch (e) { await sub.unsubscribe(); throw e; }
}

/** À appeler avant la déconnexion : cet appareil ne doit plus recevoir les nouvelles du compte. */
export async function disablePush() {
  if (!supported) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!sub) return;
  await api("POST", "/push/remove", { endpoint: sub.endpoint });
  await sub.unsubscribe();
}
