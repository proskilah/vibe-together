const en = {
  name: "Your name", create: "Start a session", creating: "Starting…", joinTitle: "Join a session", code: "Code",
  join: "Join", joining: "Connecting…", copy: "Copy", copied: "Code copied", share: "Share this code with your friends",
  leave: "Leave session", people: "Listening", queue: "Up next", queueEmpty: "Right-click a song → Add to VibeTogether",
  you: "you", host: "host", resync: "Resync", close: "Close", prev: "Previous", next: "Next", play: "Play", pause: "Pause",
  openRoom: "Everyone can control", lockedRoom: "Only the host controls", remove: "Remove", kick: "Remove from session",
  add: "Add to VibeTogether", nothing: "Nothing playing",
  s_ok: "In sync", s_wait: "Syncing…", s_ad: "You're in an ad. You'll catch up when it ends",
  s_hostad: "The host is in an ad. Resuming soon", s_unavail: "This song isn't available on your account",
  s_held: "Paused for you. Press play to rejoin", s_reconnect: "Connection lost. Reconnecting…", s_host: "You're hosting",
  p_ad: "in an ad", p_unavail: "unavailable", p_held: "paused",
  e_notfound: "No session with that code. Check it, or ask for a new one.", e_full: "That session is full.",
  e_version: "You and the host have different versions. Both update VibeTogether.", e_kicked: "The host removed you from the session.",
  e_network: "Can't reach the connection service. Check your internet and try again.",
  e_timeout: "Found the session but couldn't connect. A firewall or VPN may be blocking it.",
  cancel: "Cancel", rejoin: "Back to session {0}", react: "Send {0}", p_relay: "backup connection",
  t_updated: "VibeTogether updated to {0}", u_new: "Version {0} is out. Restart Spotify to get it.", u_manual: "Version {0} is out. Download it from GitHub.",
  t_rejoin: "Your VibeTogether session was cut off. Open the panel to go back.",
  e_code: "The code has 6 characters.", e_lost: "The session was lost.",
  t_joined: "{0} joined", t_left: "{0} left", t_newhost: "{0} is now the host", t_youhost: "You're now the host",
  t_locked: "Only the host can control playback", t_added: "{0} added {1}", t_addfail: "Couldn't add the song",
  t_needroom: "Start or join a session first", t_back: "Reconnected", t_onlysongs: "Only songs and episodes can be shared",
};
const es = {
  name: "Tu nombre", create: "Crear sesión", creating: "Creando…", joinTitle: "Unirse a una sesión", code: "Código",
  join: "Unirse", joining: "Conectando…", copy: "Copiar", copied: "Código copiado", share: "Comparte este código con tus amigos",
  leave: "Salir de la sesión", people: "Escuchando", queue: "A continuación", queueEmpty: "Clic derecho en una canción → Añadir a VibeTogether",
  you: "tú", host: "anfitrión", resync: "Resincronizar", close: "Cerrar", prev: "Anterior", next: "Siguiente", play: "Reproducir", pause: "Pausar",
  openRoom: "Todos pueden controlar", lockedRoom: "Solo controla el anfitrión", remove: "Quitar", kick: "Sacar de la sesión",
  add: "Añadir a VibeTogether", nothing: "No suena nada",
  s_ok: "Sincronizado", s_wait: "Sincronizando…", s_ad: "Tienes un anuncio. Te pondrás al día al terminar",
  s_hostad: "El anfitrión tiene un anuncio. Seguimos enseguida", s_unavail: "Esta canción no está disponible en tu cuenta",
  s_held: "En pausa solo para ti. Dale a reproducir para volver", s_reconnect: "Se perdió la conexión. Reconectando…", s_host: "Eres el anfitrión",
  p_ad: "en un anuncio", p_unavail: "no disponible", p_held: "en pausa",
  e_notfound: "No hay ninguna sesión con ese código. Revísalo o pide uno nuevo.", e_full: "Esa sesión está llena.",
  e_version: "El anfitrión y tú tenéis versiones distintas. Actualizad VibeTogether los dos.", e_kicked: "El anfitrión te ha sacado de la sesión.",
  e_network: "No se puede contactar con el servicio de conexión. Revisa tu internet e inténtalo de nuevo.",
  e_timeout: "La sesión existe, pero no se pudo conectar. Puede que un firewall o una VPN lo bloquee.",
  cancel: "Cancelar", rejoin: "Volver a la sesión {0}", react: "Enviar {0}", p_relay: "conexión de reserva",
  t_updated: "VibeTogether se ha actualizado a la versión {0}", u_new: "Ya está la versión {0}. Reinicia Spotify para tenerla.", u_manual: "Ya está la versión {0}. Descárgala de GitHub.",
  t_rejoin: "Tu sesión de VibeTogether se cortó. Abre el panel para volver.",
  e_code: "El código tiene 6 caracteres.", e_lost: "Se perdió la sesión.",
  t_joined: "{0} se ha unido", t_left: "{0} ha salido", t_newhost: "{0} es ahora el anfitrión", t_youhost: "Ahora eres el anfitrión",
  t_locked: "Solo el anfitrión puede controlar la música", t_added: "{0} ha añadido {1}", t_addfail: "No se pudo añadir la canción",
  t_needroom: "Primero crea una sesión o únete a una", t_back: "Reconectado", t_onlysongs: "Solo se pueden compartir canciones y episodios",
};
let dict;
export function t(key, ...args) {
  if (!dict) {
    let l = "";
    try { l = Spicetify.Locale?.getLocale?.() || ""; } catch {}
    dict = /^es/i.test(l || document.documentElement.lang || navigator.language) ? es : en;
  }
  return (dict[key] ?? en[key] ?? key).replace(/\{(\d)\}/g, (_, i) => args[i] ?? "");
}
