// Laf Olur sunucu bağlantısı (Supabase). Burada yalnızca proje adresi ve herkese açık (anon/publishable) anahtar durur.
// service_role anahtarı ya da veritabanı şifresi ASLA buraya yazılmaz.
import { createClient } from "./vendor/supabase.js?v=57";

const CANLI = {
  url: "https://vyfagoanejgvmtdpapfk.supabase.co",
  // Supabase > Project Settings > API Keys > "anon" / "publishable" anahtarı buraya yazılacak.
  key: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ5ZmFnb2FuZWpndm10ZHBhcGZrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczMjUwNTYsImV4cCI6MjExMjkwMTA1Nn0.21_dykkzyUGTDNmdLF8x3lt9RFGiS9Nv3idHvWxMcuI",
};

// Yerel deneme ortamı (yalnızca test aracı bu değişkeni kurar; sitede kullanılmaz).
const yerel = typeof window !== "undefined" ? window.__LAFOLUR_SUNUCU__ : null;
export const SUNUCU = yerel && yerel.url && yerel.key ? yerel : CANLI;

export function sunucuHazir() {
  return Boolean(SUNUCU.url && SUNUCU.key);
}

let client = null;
export function db() {
  if (!client && sunucuHazir()) {
    client = createClient(SUNUCU.url, SUNUCU.key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "lafolur.oturum.v1" },
      realtime: { params: { eventsPerSecond: 20 } },
    });
  }
  return client;
}

// ---------- Hata metinleri (Türkçe) ----------
const HATA = {
  not_authenticated: "Oturumun kapanmış. Yeniden giriş yap.",
  profile_missing: "Önce rumuzunu ve profilini kaydet.",
  account_deleted: "Bu hesap silindi. Yeni hesap için başka bir e-posta kullan.",
  account_frozen: "Hesabın geçici olarak donduruldu.",
  profile_incomplete: "Profilinde eksik var. Zorunlu özellikleri doldur.",
  player_not_found: "Bu rumuzla bir oyuncu bulunamadı.",
  invite_already_pending: "Bu kişiyle zaten bekleyen bir davetin var.",
  invalid_turn_seconds: "Süre seçimi geçersiz.",
  turn_mode_unavailable: "Yazışmalı mod sunucuda henüz açık değil. Şimdilik Canlı seç.",
  invalid_subscription: "Bildirim aboneliği kaydedilemedi.",
  push_unavailable: "Bildirimler sunucuda henüz açık değil.",
  too_many_open_invites: "Cevap bekleyen çok davetin var. Önce birini geri al.",
  recipient_inbox_full: "Bu kişinin bekleyen daveti çok. Biraz sonra dene.",
  invite_not_found: "Davet bulunamadı.",
  invite_closed: "Bu davet artık geçerli değil.",
  round_not_found: "Oyun bulunamadı.",
  round_over: "Bu kelime bitti.",
  not_your_turn: "Sıra sende değil.",
  turn_expired: "Süren doldu.",
  wrong_length: "Harf sayısı tutmuyor.",
  not_in_dictionary: "Uygun kelime değil.",
  not_allowed: "Bu işlem şu an yapılamaz.",
  box_already_opened: "Bu kutu zaten açıldı.",
  invalid_box: "Bu kutu seçilemez.",
  question_not_found: "Soru bulunamadı.",
  question_closed: "Bu soru kapandı.",
  verification_required: "Tanışmak için kimlik ve telefon doğrulaması gerekiyor. Bu deneme sürümünde henüz yok.",
  game_not_found: "Oyun bulunamadı.",
  game_not_active: "Oyun bitti.",
  blocked: "Bu kişiyle artık iletişim yok.",
  chat_not_found: "Sohbet bulunamadı.",
  chat_closed: "Sohbet kapandı.",
  message_too_long: "Mesaj çok uzun.",
  nick_taken: "Bu rumuz alınmış. Başka bir rumuz seç.",
  nick_not_allowed: "Bu rumuz kullanılamaz.",
  nick_reserved: "Bu rumuz alınmış. Başka bir rumuz seç.",
  nick_too_short: "Rumuz en az 3 harf olmalı.",
  under_18: "Oyuna yalnızca 18 yaşından büyükler katılabilir.",
  invalid_birth_date: "Doğum tarihini kontrol et.",
  no_secret_words: "Bu uzunlukta kelime kalmadı.",
};

export function hataMetni(error) {
  if (!error) return "";
  const raw = String(error.message || error.msg || error.error_description || error || "");
  const code = String(error.code || "");
  if (/rate_limited/.test(raw) || error.status === 429 || code === "over_email_send_rate_limit") return "Çok hızlı denedin. Biraz bekleyip yeniden dene.";
  const lim = raw.match(/nick_change_limited:(\d{4})-(\d{2})-(\d{2})/);
  if (lim) return "Rumuzunu 30 günde bir değiştirebilirsin. Sonraki değişiklik: " + nickTarih(lim[1] + "-" + lim[2] + "-" + lim[3]) + ".";
  if (/nick_change_limited/.test(raw)) return "Rumuzunu 30 günde bir değiştirebilirsin.";
  if (/nick_reserved/.test(raw)) return HATA.nick_reserved;
  if (/nick_not_allowed/.test(raw)) return HATA.nick_not_allowed;
  if (/profiles_nick_key_uq|nick_taken/.test(raw)) return HATA.nick_taken;
  for (const key of Object.keys(HATA)) if (raw.includes(key)) return HATA[key];
  if (/otp_expired|invalid|expired/i.test(raw) || code === "otp_expired") return "Kod yanlış ya da süresi doldu. Yeni kod iste.";
  if (/Failed to fetch|NetworkError|network|fetch/i.test(raw)) return "Bağlantı yok gibi. İnternetini kontrol edip yeniden dene.";
  return "Bir şeyler ters gitti. Biraz sonra yeniden dene.";
}

export function hataKodu(error) {
  const raw = String(error?.message || "");
  const m = raw.match(/[a-z_]+(:[a-z_]+)?/);
  return m ? m[0] : "";
}

async function rpc(name, args) {
  const { data, error } = await db().rpc(name, args || {});
  if (error) throw error;
  return data;
}

// ---------- Oturum ----------
export async function oturum() {
  if (!sunucuHazir()) return null;
  const { data } = await db().auth.getSession();
  return data?.session || null;
}

export function oturumDegisince(fn) {
  if (!sunucuHazir()) return;
  db().auth.onAuthStateChange((event, session) => fn(event, session));
}

export async function kodGonder(email) {
  const { error } = await db().auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  if (error) throw error;
}

export async function koduOnayla(email, code) {
  const { data, error } = await db().auth.verifyOtp({ email, token: code, type: "email" });
  if (error) throw error;
  return data.session;
}

export async function cikisYap() {
  try { await db().auth.signOut({ scope: "local" }); } catch { /* yerel oturum yine de silinir */ }
}

export async function baglantiKaydi(event) {
  try { await rpc("log_connection", { p_event: event }); } catch { /* sessiz */ }
}

// ---------- Profil ----------
export async function profilim(uid) {
  const [p, t] = await Promise.all([
    db().from("profiles").select("id,nick,birth_date,adult_declared,share_consent_at,deleted_at,frozen_at,settings").eq("id", uid).maybeSingle(),
    db().from("profile_traits").select("trait_id,position,value").eq("user_id", uid).order("position"),
  ]);
  if (p.error) throw p.error;
  if (t.error) throw t.error;
  return { profile: p.data, traits: t.data || [] };
}

export async function profilKaydet({ uid, nick, birthDate, consent, order, values, exists }) {
  if (exists) {
    const patch = { nick };
    if (consent) patch.share_consent_at = new Date().toISOString();
    const { error } = await db().from("profiles").update(patch).eq("id", uid);
    if (error) throw error;
  } else {
    const { error } = await db().from("profiles").insert({
      id: uid, nick, birth_date: birthDate, adult_declared: true,
      share_consent_at: consent ? new Date().toISOString() : null,
    });
    if (error) throw error;
  }
  const keep = order.map((id) => '"' + id + '"').join(",");
  const del = await db().from("profile_traits").delete().eq("user_id", uid).not("trait_id", "in", "(" + keep + ")");
  if (del.error) throw del.error;
  const rows = order.map((id, position) => ({ user_id: uid, trait_id: id, position, value: String(values[id]).slice(0, 80) }));
  const up = await db().from("profile_traits").upsert(rows, { onConflict: "user_id,trait_id" });
  if (up.error) throw up.error;
}

export async function paylasimOnayi(uid) {
  const { error } = await db().from("profiles").update({ share_consent_at: new Date().toISOString() }).eq("id", uid);
  if (error) throw error;
}

export const hesabiSil = () => rpc("request_account_deletion");

// ---------- Davet ve oyunlar ----------
export const oyuncuBul = (nick) => rpc("find_player", { p_nick: nick });
// turnSeconds: 60 (Canlı), 43200 (Yazışmalı 12 saat), 86400 (Yazışmalı 24 saat). 0008 göçü yoksa yalnızca 60 çalışır.
export async function davetGonder(nick, length, rematchOf, turnSeconds = 60) {
  const base = { p_nick: nick, p_word_length: length, p_rematch_of: rematchOf || null };
  const { data, error } = await db().rpc("send_invite", { ...base, p_turn_seconds: turnSeconds });
  if (!error) return data;
  if (error.code === "PGRST202") {
    if (turnSeconds !== 60) throw { message: "turn_mode_unavailable" };
    return rpc("send_invite", base);
  }
  throw error;
}
export const davetCevapla = (inviteId, accept) => rpc("respond_invite", { p_invite: inviteId, p_accept: accept });
export const davetGeriAl = (inviteId) => rpc("withdraw_invite", { p_invite: inviteId });
// 0006 göçü kurulmadıysa null döner; kutu başlıkları o zaman "Zorunlu kutu" görünür.
export async function kutuBasliklari(gameId) {
  const { data, error } = await db().rpc("game_box_titles", { p_game: gameId });
  if (error) return null;
  return data || null;
}
export const oyunDurumu = (gameId) => rpc("get_game_state", { p_game: gameId });
export const tahminGonder = (roundId, word) => rpc("submit_guess", { p_round: roundId, p_word: word });
export const pasGec = (roundId) => rpc("pass_turn", { p_round: roundId });
export const sureDoldu = (roundId) => rpc("claim_timeout", { p_round: roundId });
export const kutuAc = (roundId, index) => rpc("open_box", { p_round: roundId, p_box_index: index });
export const soruCevapla = (questionId, yes) => rpc("answer_question", { p_question: questionId, p_yes: yes });
export const oyundanCik = (gameId) => rpc("leave_game", { p_game: gameId });
export const emojiGonder = (gameId, emoji) => rpc("send_reaction", { p_game: gameId, p_emoji: emoji });
export const engelle = (userId) => rpc("block_user", { p_user: userId });
export const sikayetEt = (userId, gameId, chatId, reason, note) => rpc("report_user", { p_reported: userId, p_game: gameId || null, p_chat: chatId || null, p_reason: reason || "diger", p_note: note || null });

export async function turTahminleri(roundId) {
  const { data, error } = await db().from("guesses").select("id,turn_no,user_id,kind,word,marks,solved").eq("round_id", roundId).order("turn_no");
  if (error) throw error;
  return data || [];
}

export async function turBilgisi(roundId) {
  const { data, error } = await db().from("rounds").select("id,round_no,status,solver_id,revealed_word,revealed_meaning,points_awarded").eq("id", roundId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function turNo(gameId, roundNo) {
  const { data, error } = await db().from("rounds").select("id,round_no,status,solver_id,revealed_word,revealed_meaning,points_awarded").eq("game_id", gameId).eq("round_no", roundNo).maybeSingle();
  if (error) throw error;
  return data;
}

export async function oyunlarim(uid) {
  const mine = await db().from("game_players").select("game_id").eq("user_id", uid);
  if (mine.error) throw mine.error;
  const ids = (mine.data || []).map((row) => row.game_id);
  if (!ids.length) return [];
  const [games, players, invites, rounds, boxes, questions] = await Promise.all([
    db().from("games").select("id,status,outcome,word_length,turn_seconds,current_round,created_at,updated_at,finished_at,created_by").in("id", ids).order("updated_at", { ascending: false }).limit(60),
    db().from("game_players").select("game_id,user_id,seat,box_required,left_at").in("game_id", ids),
    db().from("invites").select("id,game_id,from_user,to_user,status,created_at,expires_at,kind").in("game_id", ids),
    db().from("rounds").select("game_id,round_no,status,current_turn_user,turn_deadline").in("game_id", ids).eq("status", "active"),
    db().from("box_openings").select("game_id,owner_id,required").in("game_id", ids),
    db().from("match_questions").select("id,game_id,kind,step,resolved_at").in("game_id", ids).is("resolved_at", null),
  ]);
  for (const r of [games, players, invites, rounds, boxes, questions]) if (r.error) throw r.error;
  const others = [...new Set((players.data || []).map((p) => p.user_id).filter((id) => id !== uid))];
  const nicks = {};
  if (others.length) {
    const pp = await db().from("public_profiles").select("id,nick").in("id", others);
    if (pp.error) throw pp.error;
    for (const row of pp.data || []) nicks[row.id] = row.nick;
  }
  return (games.data || []).map((g) => {
    const ps = (players.data || []).filter((p) => p.game_id === g.id);
    const rival = ps.find((p) => p.user_id !== uid);
    const me = ps.find((p) => p.user_id === uid);
    const inv = (invites.data || []).find((i) => i.game_id === g.id) || null;
    const round = (rounds.data || []).find((r) => r.game_id === g.id) || null;
    const opened = (boxes.data || []).filter((b) => b.game_id === g.id);
    const reqOpen = (owner) => opened.filter((b) => b.owner_id === owner && b.required).length;
    const reqTotal = (p) => (p?.box_required || []).filter(Boolean).length;
    return {
      id: g.id, status: g.status, outcome: g.outcome, length: g.word_length, turnSeconds: g.turn_seconds,
      updatedAt: Date.parse(g.updated_at), finishedAt: g.finished_at ? Date.parse(g.finished_at) : 0,
      rivalId: rival?.user_id || null, rivalNick: nicks[rival?.user_id] || "Rakip",
      invite: inv, round, question: (questions.data || []).find((q) => q.game_id === g.id) || null,
      req: g.status === "active" || g.status === "finished"
        ? { me: reqOpen(uid), meTotal: reqTotal(me), rival: reqOpen(rival?.user_id), rivalTotal: reqTotal(rival) } : null,
    };
  });
}

// ---------- Sohbet ----------
export async function oyunSohbeti(gameId, rivalId = null) {
  const { data, error } = await db().from("meetings").select("id,ended_at,chats(id,closed_at)").eq("game_id", gameId).order("matched_at", { ascending: false }).limit(1);
  if (error) throw error;
  let meeting = (data || [])[0];
  // Aynı iki kişi yeniden eşleşirse sunucu açık olan eski tanışmayı (ve sohbetini) kullanır; o tanışma eski oyuna bağlıdır.
  if (!meeting && rivalId) {
    const r = await db().from("meetings").select("id,ended_at,chats(id,closed_at)").or("user_a.eq." + rivalId + ",user_b.eq." + rivalId).is("ended_at", null).order("matched_at", { ascending: false }).limit(1);
    if (r.error) throw r.error;
    meeting = (r.data || [])[0];
  }
  const chat = meeting?.chats?.[0] || (Array.isArray(meeting?.chats) ? null : meeting?.chats) || null;
  return chat ? { chatId: chat.id, closed: Boolean(chat.closed_at || meeting.ended_at) } : null;
}

export async function mesajlar(chatId) {
  const { data, error } = await db().from("messages").select("id,sender_id,body,created_at").eq("chat_id", chatId).order("id", { ascending: true }).limit(300);
  if (error) throw error;
  return data || [];
}

export const mesajGonder = (chatId, body) => rpc("send_message", { p_chat: chatId, p_body: body });
export const sohbetiKapat = (chatId) => rpc("close_chat", { p_chat: chatId });

// ---------- Anlık değişiklikler ----------
const TABLOLAR = ["invites", "games", "game_players", "rounds", "guesses", "box_openings", "match_questions", "game_reactions", "meetings", "chats", "messages"];
let kanal = null;
let kanalUid = null;
let yenidenTimer = 0;
export function dinle(uid, onChange, onStatus) {
  if (!sunucuHazir()) return;
  if (kanal && kanalUid === uid) return;
  birak();
  kanalUid = uid;
  let ch = db().channel("lafolur-" + uid + "-" + Date.now().toString(36));
  for (const table of TABLOLAR) {
    ch = ch.on("postgres_changes", { event: "*", schema: "public", table }, (payload) => onChange(table, payload));
  }
  kanal = ch;
  ch.subscribe((status) => {
    onStatus?.(status);
    if ((status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") && kanal === ch) {
      clearTimeout(yenidenTimer);
      yenidenTimer = setTimeout(() => {
        if (kanal !== ch) return;
        const u = kanalUid;
        birak();
        dinle(u, onChange, onStatus);
      }, 3000);
    }
  });
}

export function birak() {
  clearTimeout(yenidenTimer);
  if (kanal) {
    const old = kanal;
    kanal = null;
    try { db().removeChannel(old); } catch { /* yok say */ }
  }
  kanalUid = null;
}

// ---------- Bildirimler (0009 göçü) ----------
// Herkese açık VAPID anahtarı (gizli olan yalnızca Edge Function'da durur).
export const VAPID_PUBLIC = "BCrwZ2Z4BF937JZ4JsDfBTQo_2HJVZZk9aHHtV5KItdPi0llC52w8ehAR_HF-4Vchftcxl0L7d0Z5LulUWamW0E";

export async function bildirimKaydet(sub) {
  const j = typeof sub.toJSON === "function" ? sub.toJSON() : sub;
  const { error } = await db().rpc("save_push_subscription", {
    p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth,
    p_user_agent: String(navigator.userAgent || "").slice(0, 300),
  });
  if (error?.code === "PGRST202") throw { message: "push_unavailable" };
  if (error) throw error;
}

export async function bildirimSil(endpoint) {
  const { error } = await db().rpc("delete_push_subscription", { p_endpoint: endpoint });
  if (error && error.code !== "PGRST202") throw error;
}

export async function ayarlariKaydet(uid, settings) {
  const { error } = await db().from("profiles").update({ settings }).eq("id", uid);
  if (error) throw error;
}

export async function sohbetinOyunu(chatId) {
  const { data, error } = await db().from("chats").select("id,meetings(game_id)").eq("id", chatId).maybeSingle();
  if (error) throw error;
  const m = Array.isArray(data?.meetings) ? data.meetings[0] : data?.meetings;
  return m?.game_id || null;
}

// ---------- v55: rumuz değişikliği ----------
const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
// "2027-01-14" -> "14 Ocak 2027" (tarih İstanbul gününe göre sunucudan gelir)
export function nickTarih(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  return Number(m[3]) + " " + AYLAR[Number(m[2]) - 1] + " " + m[1];
}
// 0015 yoksa (fonksiyon bulunamaz) null döner: istemci eski gibi çalışır.
export async function rumuzDurumu() {
  try {
    const rows = await rpc("my_nick_status");
    const row = Array.isArray(rows) ? rows[0] : rows;
    return row ? { changedAt: row.nick_changed_at, nextAt: row.next_change_at } : null;
  } catch { return null; }
}
export async function oncekiRumuzlar() {
  try {
    const rows = await rpc("previous_nicks");
    const map = {};
    for (const r of rows || []) if (r && r.user_id && r.previous_nick) map[r.user_id] = r.previous_nick;
    return map;
  } catch { return {}; }
}
