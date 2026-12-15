import { loadSettings } from "./storage.js?v=30";

let audioCtx = null;

// v56: iPhone'da uygulama arka plana gecince ses baglami 'interrupted' olur ya da kapanir ('closed').
// Durum 'running' degilse her zaman resume() denenir; kapaliysa ya da resume reddedilirse
// yeni AudioContext acilir ve kutu zili yeniden yuklenir.
function makeCtx() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  try {
    audioCtx = new Ctx();
  } catch {
    audioCtx = null;
  }
  return audioCtx;
}

let recreating = false;
function recreateCtx() {
  if (recreating) return;
  recreating = true;
  setTimeout(() => { recreating = false; }, 300);
  const old = audioCtx;
  audioCtx = null;
  if (old && old.state !== "closed") {
    try { old.close(); } catch { /* zaten kapali */ }
  }
  boxBellBuffer = null;
  boxBellLoading = null;
  const ctx = makeCtx();
  if (ctx) {
    if (ctx.state !== "running") {
      try { Promise.resolve(ctx.resume()).catch(() => {}); } catch { /* sonraki dokunus */ }
    }
    loadBoxBell();
  }
}

export function unlockAudio() {
  if (!audioCtx) {
    if (!makeCtx()) return;
    loadBoxBell();
  }
  const ctx = audioCtx;
  if (!ctx) return;
  if (ctx.state === "closed") {
    recreateCtx();
    return;
  }
  if (ctx.state !== "running") {
    let p;
    try {
      p = ctx.resume();
    } catch {
      recreateCtx();
      return;
    }
    Promise.resolve(p).then(() => {
      if (audioCtx !== ctx || ctx.state === "running") return;
      // Sayfa gorunur olunca (dokunus olmadan) resume calismayabilir; o zaman sonraki dokunus dener.
      const ua = navigator.userActivation;
      const gesture = ua ? ua.isActive : true;
      if (ctx.state === "closed" || gesture) recreateCtx();
    }).catch(() => {
      if (audioCtx === ctx) recreateCtx();
    });
  }
}

if (typeof document !== "undefined") {
  const onTouch = () => unlockAudio();
  document.addEventListener("pointerdown", onTouch, { passive: true, capture: true });
  document.addEventListener("touchend", onTouch, { passive: true, capture: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") unlockAudio();
  });
  window.addEventListener("pageshow", () => unlockAudio());
}

function soundOn() {
  return loadSettings().sound !== false;
}

function env(startFreq, endFreq, seconds, peak, type = "sine") {
  if (!soundOn()) return;
  unlockAudio();
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + seconds);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + seconds + 0.02);
}

export function playKey() {
  env(640, 280, 0.09, 0.045);
}

export function playDelete() {
  env(320, 140, 0.08, 0.04);
}

export function playClear() {
  env(380, 120, 0.14, 0.04);
}

export function playChime() {
  if (!soundOn()) return;
  unlockAudio();
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  [523, 659, 784].forEach((freq, index) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const at = now + index * 0.07;
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.235, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(at);
    osc.stop(at + 0.24);
  });
}

// Kutu sesi: Hediye 1, yükselen müzik kutusu, 2 saniye, fade out.
// Kapak 2.25. saniyede açılıyor; zil de o anda çalar.
const BOX_BELL_B64 = "SUQzBAAAAAAAIlRTU0UAAAAOAAADTGF2ZjYxLjcuMTAzAAAAAAAAAAAAAAD/+0DAAAAAAAAAAAAAAAAAAAAAAABYaW5nAAAADwAAAE4AADT0ABEVGRwcHyQpLCwwMzc3PEBESEhMU1hYXGFlaWltcXZ2eXyAg4OHio6OkZSXmpqdoaSmpqqsr6+xtLe6ur2/wsLFx8rMzM/R1NTW2dvd3eDi5OTm6Ors7O7w8vL09vj6+vz+/wAAAABMYXZjNjEuMTkAAAAAAAAAAAAAAAAkBDgAAAAAAAA09No5j1oAAAAAAP/7wMQAAAzMI0tUkAAqhBVoPz2wSAAAKd3sScsjAOBsnKAAAwyCAYYtGjRzhj/6HucACPDw8P/gAAf///n//hhn8AA//jhgAAAAgP/+pBH+IDx/5pAB3iA8P/qQAAAAADw8PDwwAAAAADw8PDwwAAAAQHh4eHpAAAABAeAAAAAAABkTEPvmAwEBAAAhSYCwCZCCwYQJLZgTgQGFIKiYvIkpgxAQGmGcYYRYdRtWCCGCSIuYLQEg0AsYzYeACAMMaYSkWAHIBIiGDHxsauQrCgpJMdEQEmioeDoJ4pGYWQWoWtFnS5k5mAxF5XSidJ3KGXZazDTlU1arvH+b5jKqtLKa1N////////TVaWlrU1N/EoSBoSnf9QNCUYHSqoAAAn3AAAh4wAAAwIAiHAamA+CIYPYnxnNhSmsgJmYcgg5hEg/GDGGcYDIORglgnGGOP4YIwDQKAqYdBYWWgYgyBNgAcOMy6VWU3MkrnJ5AvpM6B1ZczdAd7EMAAABzf4GewYDIqUFoQuDYYFgo5jS3ZmcQM6YCgLgcASYNoNgjAkMCwEEwzyBzDAAZAIAjs5MzrEQScYAaBGLWYdAvutA0qyB0OYbFlwk1EuNde9NAAAAa//gAAMYC4GXMMHHTDkY2ntMlp9M0Mw+zPxQMTDQyOkTDghgA4UHRpJoQttEMW4jxAe1l7ZpVQTO8dXY/JqtzGkw1lf5jjl3tb/0+VnOvw1sAAEaA4BMLBAUWjykLJJvsgZXxjxqjgLgq5ERkILkURUbja+AxQCS9gp66eVmFgchcx98pdc5378vxu00ss93S54Ybzw+4M4/9wETkyoAAAQp98AAAYxYXkHAxCoIAKREGgYLs5RkaiOGOkZgoCagepRmHg4pmi1CxevFI7CjAhR03l7nvl7916kX+is9/H8s+3a2f/Wg6YW8Y6qkAAEPFzzFDizZkghkz5rpRkOsdGb8F8cGhmHk5mEEY//tQxN8AS1RdLV3qACFRDKT1nxh12SAITMyZzCQNDRv4TekiQcC2pRbxler1yrWrcpef/dYZb1n3VeymdqgABHv/8AAAChQKGhwIOQgpcdyabHyCfmBSNEeMg2Fx8C4MM8C5UIZF+mawDJ3+cGnZZH5umCi/tGKq1l7+n9L3uWBk9ZW/MAAJ37/AC2FOiqh3Y4AEYAISZgurKmLsFWYKxMIbsCYiIpvyi+CUTiO3Lmfq/kTVop3szzL7OPM7TJswAAwJoEZlSFUwAAACJ43+AP/7UMTlAMpoYymt+4QpNIwlEb9shQABQANo4JgGBYcBZgyDptp+Zvyb5g+CKTphKHZgADbdwQGYsDL5wP0mxjxIhOgvRYDcvlRS5m7LOJtZ3rU+YD/qd2/UACAJAPEPYcZR4IQAAAAAFOgaAtmAGgBpgKgBYYCgAimAKhzRgGYCEqYw6gBIMCyALzIIy9k0XgTsMBIAFFnmASgE5gBQAYAAH8ws8K1EYCY8BAYGwAxcM0gg8jAeBekXLRgFAKAIGAwDQEzCtDFDCWQYAxz/9Jv/+0DE8gDJyGMnrPtiYR4MZNGvbIRB9TeBzBHAsMCQA4wDAGgCAh///sTa/F3/h9lhahO6wsJ////nnn39yTOkqA5/Eaj6oAAAAAd9AAAMABEIFANACMBkCQwDwAgaAQYfhcxhABpm4ImYZRhV5ifBymFMCuYB4ChgLgXAIDIwBAKzAqFtMccXA5BhNiKTCAFjCDy6nLMGfDZyQwYPQkztaHp6XU1Njdx/6ampqalncf12tapqsv/7MMT3gEjYYSmtdMWhDYjlNY9kTNq0us8q1azvGrx2+szdgAAN/CR4IFF1wACMeZNpeMTE5oyNBejitSqMfUaAyAAowNCYuuwtSkAgUYIMOccCwYjhAYfASDgCcF2mxpLGCZHGA4AM4faL4U395y9Is9XalnP4zfzqWpd/Mf39akmXMB70AAAAD/gAAGKoMYgSIRdioxjOmJeIqf/7YMT1gAlwYSn12AAqoJMp/z/gmJPwnJr2R+mQ4HqYcC8YIgQhqYAgOwgQgaYhAkcSGaYMg4jOyKH6krc0uMUBayhpWeW8Of+nZ7MzeNLupU/PLK/jurh3WVshN+AAH/gICA0CcZkBhUA3uzBxQPMPoHwxNZ9jD7BtOhLAx1RyBQAAQJHUCUBvKGsUOQkgYtZi0RICEaJLliz+7P/vc/bsTsP5D86SRh4fKoh1pAAAAK/wAACnQVDSoQzBhhs8mGoYiYuooJovxCmBqJgYuKZESgwEp9KWyEwGFDqIsQhTIa/JMZRGxwQtFefPnc+/+OVm/2kleepR2/swTH4SUqsAAAAP/P/7YMTzgU/AiS297YAphw7lNa90jQOFHph5kO7IlTnKMUoYwylQWDckVSMVYZEnXGeYgIMY4WuZhgNympcMPIjsHyamiFChNJg9Wl/fZPe/Wr89njFJmtWu61XBvj5K7kdK0AAAAc/wAAAoFBCAGlzALguTBlIwATdDAxC8NlUvIxyxNDybQDMDXcuVwwZ6eABMepHDfbWYiMLhQy7tNy1ez/eFjm7dFWLdHa0bUS9HUCAAAAAT7AssaDgRyoZGbMGHOVkYxwVZp5PImOME6cZoChzOVUX7dddR0BJQPiNHaxxhwAgmOyzLvzWOX56ouZ2KfZV+r3/ktyM4quwAAGB/qAAAVv/7QMT7gUvcdyms+6RhQAqlNZ9sjQkYosONMER5zLmIOROZGQUhjSzjGGiEedfQEQEfkHFrPSBQ5nwAQWZY2+ecajxedqNJTc+xrCpSXaLLGlns+1hdUsuHNfjTSAABC7/wu4wAADl2FUAEwCwHTA5BlMBsocwggfzIbULMKMJ4wcARjA6AwBwIjIlH1YyAAsWAFEiJyu2m0J4GaPKdxp4EGv3DHpVr1/av+5/MtQAAABAAAFAG//tAxPSASkhhKaz7hGFKjGT1n2iNg74mwAAAAAAuBsYBouZgFgbmBCJcqiYC4chlvDdGkEIaaPC9xzOOOGuGW8ao+LpgsAPDwERnYAxGDIGUYGgEgkEuYC4AbjGFWFAYhwWxinpmmNsE+YBgABgXAAM4MBEDMwKQizCdBfhwwGgpzEaCCU0bqpe7hhTgtGC0ByYFYHRgRgTmAoAmzprTWqaHO0UvMAEBIKABg4AAGAAs+eFrrOb/+0DE8oBJvFUprXskaS6K5P2PaI0af7+4fzc/Ks71LhKqGlpa1r+egAAAAAG4AADkgkA5QZHoUAdMDYF0xGA5DEHDsMuUb4xC0+Tu9SoMtEYwwpQnDBnAmAgDZgNAimBEBKDgcTB4azI4uz4AXDJUQBoS0xS/q7HGXK7qdhhKY5joH5goBIYAsod6HbGX//P/OU1cM5+9Saxuc1rDKuByqoYAAAAAAL+AAAEAFAgAsv2PAKueYP/7QMT2AEn8WyWs+0RpRwlldrzwBQAAxgVkdGE0C2ZfyHJjwKBm4scMYaQVZ55G0iYYgoQXeNBNWURhEcVhyYQgw+cev5yKff1SRhoEJWEraSvC3Xs2+/3nPu9s42d8q/37iRiw2fE/TTIAAH8BAsIawsgAQSqUGKmDqL4YTgNxg1pSGFoVodbBO5iUA1GJ4JhwejwJmAgGseAQbIYGAIQnAw7EgD/S1nii32NmBIrBwRKMSLeu//twxPWAF4CdJ/nvAAHgj6U3vdAFVst4b3j+qtjHKktkb60Y5WqlIAAAAAF/AAAZYH2WKFzsAFGmCeIyYMQC5lXlpmJCgMapZ6Zh5g1GSAuYhDQEAZgEEIumFwA7pKGDqaxMAgBltJVnq9nKywVQmZsV/7uvc+720cFnC2tovwF7hRAAE+CtaAFrQOAIa2IgCRwnsSEMM54VgwZywzqzMwMTsAUyEDggfl+BkDiAGvym8IBCdgkAOJDTZ/DOextN0IQCXHhe8v2Kt5cqHJ0YmBbim1+HH7r4AAAMB/AAAAKwKaq8wBgYLDMFgR8wLQJjHvIcMBhHs2Nj8jCkCRMgj4wcCzAoGqs7FhyhkmUcPe4KHkQdeWxTOjsuElaTCt2qP//C1v8t5fVs1tXeWcu1vszTj4AAAABPg//7UMTtAU0UcyvvZ6phdo0lPZ90lWh5uZkH35ZA+jMKIboxoQhTGGSLMfYho7CC4TEWBCNhFRZQFgsMCXqGQVbQyInfYiOriRHG3RdlN0RFAsFTMs7/273NfzH98+zZrfTICsN+aWqwAAAAG/AAAIYorISRCBSNoVBwQMsZJjUYi8UZf9UaBpiJhMhAGQQmHCF7S5zwhirJbBy/LZIHrVaueVfgkDWhJ7PefbwiGyvO2UBqPvb+4gAPfBd4AAhc6PBZswKBwyDKo0uBI4nmk1j/+1DE5wFLYFcr7HuEqVYNZP3uGW1Pc5DxZDEfAhEgdCICJEloTNVcR1DiYIgQS12py3Wrf5RMRADrraxKdc7to51IijKDcKy62j7DqogAAAiP8wAAIgAAgASWAkBswCQBTAFAfMCcI0xxAojOeB2MLFMMyakLjFMC8MHwF4BAYgoA8vnDyFrSAQKJf6XMXfWN0E9XzgAWCJsxeYll6oXwfjCINYTEbxKswwYDBF+Omy+LvpDklYY/E5XzywsXZRSYH1QxGAAAAAAABfHgGAAA//tQxOwAS3RvJ6x7hKlejWS1j2yVAAYDSAPGDoAlxgDoBMAQKQwAYANMAvAcDAcyHYyjgGoMAeB9TFWQWIwdsL4MniGOjNCjV4yYAPIMkxGnTCNgT83Bof6MKzAXzAGAeMJkBwCgqFYC5CDUYBIOpiDBcGl2a6YvINANCZM/cIIwbQFjGSQSOKUgwwYgPQcHYOgvmFCFCYP4HaYIjAAMCgR4CgEGAWAEYEQD5jXiImIAAMYJgYpgpgfGAsAeWAKR0BQwJwRjA1AQRTBIAhaJLf/7UMTvgUnkTymu+0gpRI1k9d8NNaWOtCa7MUq2QQGxN/ImyJiUNvs72Of//M5/D78Hg6DT+9OnMAAAAAAH4AAdgSAejQjAJQ1IQBzAOANCBDzA5EPMDUYgwWRXzATCoMN0XY0iz8DMuClMCACMKAGGA6AEFABY4lS+lVZSdQNCoxFJ45cOIwjCIiAtQFMF5X+tb3MspAAAgAkzEgCpt1YZl1r+fr//872O+67vP+/dFFb4ggAAABAB/ltRCEXlEajCSqMYHRxkGCUIAYJoDQH/+4DE/IAO3IUnte0AI6QU5fc/4giW/MEsEQRCFmB/CKYLQZYVGA6B0BC1F3koAg+/DC3i7Bi9Pm666GBoMALKndjWNr9VOO8FjaJKVmmGGGWFbH///zy+zU0qcPNXtr+qpxAAAAAAF8AAF9iIDAILmAggu8GAowarDKgONYtEK8U1/pDHhLMK8Mw2ZmdjNVBEMI4BEWAyRQWAUxAwCLR38YeFAADAJAZMIYGwyERvDAJANUaXPLIjLLfd0258wCAaxYQ1/a+CYaXyGY6hFuF+uzT+qs0xgAAP4u0IAFRIsA7CBgLMTUDOgk/KHOKnTNYBKMAoDMwXgkDTjZsMn4Kwx5CcwkBQwPAcs+qQWCaAJtwF5iACjDkWjqQQQcOKNTav1O01Fn9yUtkIAlDj1kdv+Z5Vv73/3Sfz71l6L7TQKpkwAAAAABegAB5l/LDRlwBQEmBzSCgobjoxkvNHEsiQHQwAhjTE7tVMKQScAv/7YMT4gE9wiTX97oAho47mvZ9w1QqBYB0CABK8T7CAJX6vUs8sKYDYZZkBitmCOAsAgAV7Mtfqlpv18spioA2LB+wZG8lcoKlMquQvgpR/KJlgAAH60ZIpQAIA6oQ4FmAGCYTBZj+4mQWAZ6IJ5gWgKmF2EwbhSUhnqhJGngeJGYOCCNiU6gS+YcYGioAQaZyVBz/2CAGvowF/ozcvd/K+6ZCFxZW2ZzuOPMv1r/3r9duawNfblDparHAAAAAAJwAAHDLoA4VgYCIPiQHMHDMFCI204iWznWagYzN5g5CdGnHJ8ZUAbBi2J5g4DhgiBJZMvQxNnETdhG8LAoYkh0c6GmTDyv/7UMT+AU50gy/ueEupqo9mPb91DXVAkanb+P/zVKgFIhtsV/w52s00tCm0JemAAAAEAHw09vQSBDQJbHgAwKQFjc+9XMguzPUB2MDoHIwRB1TO743Mj4VMw/GIwGCkqgAuAoAZVql0ogOBSEBRGXp0igJimAQOA1gysLvS2/zWNSaXQNFpe44+1P56AVtU1bhQAAAAAC+AABtTqcHANpS+BxwMBIEwLRhKBamCwJkY0wnIsF4DhijceFWM+EAgitgYfzCQCBgAQ/U0X3g/7OD/+2DE7AFNIIUv7nhLqZ4PJb3PcQ0aAzHySMHXwwEB1zOy70Zl13Lf3JoYCQYebWXMMdVv7hz9Z3cPu4xRCJdAAAFw3UUGFQxAQFxRAsaaB3NGEuLEYQ4cxmkhOmEKCyYRAzBpj5WGTcJsYujmYOBYYMgmYCgGGAITAEux338UzBAHBhJnByfiQeK7pJ/W8//WdYhCIMFmePllcioQRA2qUAAAAgAvAAAVerSTEYONFOTGAUw9PNSCzCfExHZMYcNYwQQLjBgE5M82RsyKg4TIY6MDAthzurWV6/UQmWQCoFAhRPWgsMGysMPRmms95+9WCQKFARpufz7wQO13UXKgAAAGAH7/+1DE+4BMeGMv7nuqIYmLJX2/dQ3LJEIiOARKMkgEVB8QNbsHlQhs3eZNQVAKD5MLkD82ziUTOVAvOSAgE1mKARahI9rDp2Xnc0wEDMWaD4PIFGqxn5fqltY/+tUxCMKRnUigQDgrfO7kKokgAAAAADcAAC6ucwwAxZNrgKBmeDjc8w6QIhkRYyIg8zAIBbMDoZ4zgcoDGMFEMimMwwJjBYPBQHL0DwCX5L4wysGAIx2PTfEZLMPDKqW5//+9eVAg4u/+7U1LJ6Ryd2UzwoAA//tQxPWBTSB7Lex7hOGECuV9n3TUH4XarEgNMiEAQUxZgyHY7pEwcg6TBDFgMwUUMwnQjDDaHNNzPRUz5hVTKcYjDQGRIClVS0QCAldUYfdhgVA0wwDc5NH4mGJS2BorLquX63f6QgcybPL9WsbP5Y75dxy5h3m+4XcKpwAAAAQANwAAFgwYGIZgAOdMvoYKpGYEgW/DL98yRQ1AcBgYXISpuPJ3md6DyakCBjkGmFAQBAEXvQKbm7MFKosKChmOnJ4FDVTaBYeltNj/5czIAf/7UMTuAEvcYS/t+4hhcQrlvb9tDEs/7o2W/8Zi51eplgAAACAD9suWqX6DASgOMBAUwODgccTBrRMaNc9Y1DCRtMBAWIxqa0DC8EQMRTzAh4wEHQXSAU3cyLwwu8CARjqKZpkp3OzNUtbHL//VUhCCYHp//PlXcMqQlCir05hAAAAAAD5AABoiM4oAA0RQmEJKFzUQA5ujIZJRGRoGOAQTDCUEbNemH0zMAzzPoqMUANAmp2sM01r0olbgICzEAHOinwmCcJn73ef//+KHxQD/+1DE7YFMNGEr7XuGqaOQpP2vdNQrX/d2DostNHoqoAAAAQAPw5LOk6VrJmmAQEFCeDhMafKBjdqHXVyYKGBhIhYmtssyZf4QpnoRGKwWYOAxZxIdxH3iMGNzGAAMjI4AQAwKuNGZdZy5//+KnTFuf93AEX14WbQqmnAAAAMAPwAAKV9lH0Oyj5hEDGAgKHCMy0nSodz56QMNmEACvGDvU0YBghgXSwsNA0DSvTwWc9kDxhwy/hhZmZfIpDO7KquWPf//9qjF9TfPPqeXAAAA//tgxOWAS/BXK+37iGl5jGW9z21EAEOBnLFh0ACEsSEhITkUDHDYET3OxMYxGIDC2D7Nwd7sz1gsToygDNIkJpbp7JytKpJW4CN5jgMfbLCwHSX8O87//vFqibJpIqC22opwAAABADhAAC5BqVAXAq0AoDBCQoQZhR5h4wH6DmZWHxhPh7mu49eZhoX5wBwZiKmJBgAAEA65Hbu1IbWABpMB+gWDXWltrHL///94lP9x6X/0xCkAAAKAHzpZE9jQ5MNASgSFRqQsFq49WPEamYB4vhijXJGGKJEYaiWDQXBprpsKfc1v4oy8uAAWJ496KT+01Llj3///gxj2aDbO/TdViFAA//tAxP6AS2hfK+37iGFni+W9z3FEAAICOAAAJW4Cw6EhU4QFBLMicnj0HLDmN+BMYMIDhhWBMmySnmZrQMpxYYNLoYJpHqpNxdKURtwEBZhQIbe1Lrqb1v////VApzp0nKlgAAABADgNaZSwJNFeQKASqXhgKaJOmPWptUkZgXGECIeakERplShrm3HRk4uYcFFkEH10OXVqStkAJCDtAVEmRWbWPf///81P86VvaUAAAAUAfiD/+0DE9ABKUFUt7ntqIUAKpT3PbUQANStEwEgrKAgPHhQDNRnVMZ8GhCIhgoBAmCuOwZh2/hjji0GdNoBJhkFTjHgFM5krU6V3m9Cpacqsl+odl1Llz///7MotZWiVCz9TTQ6iZYAAAAwJ+DutOZql0tUvWFDIDHZwJ6ZPsGA4JpZEYYgMpuHmnmeQByCz4ecAUPl507F8t2lEbcAuuYIHGVsD11scsf////j6491lUz9Ghap5MP/7QMTzAEpkVyvue2ohNAqlfb9pRAAAAQK4AAAlMkUTIAT1iAIDTgYIB6UFEjHFAHLAKxg4iqmm1SeZOohJsicZKPmHBwCAC+auGv1akrZAXGOQI1GLXO87////JWLcwngKZYAAABQM4dG6i1y6Cl4UAFdgooMBNBFFmMyBiCeYH4jBldRIGMCGkaxuARTCXuXq2z8yevHGjlUOdUiyaW5Y5c///9tjXHurr/RViUAAAAQFOGAA//tAxPMASeBVK+17aGE0CqV9v21EJVBKjhCBbAWBY6FCgMEWwERIieCIB4HCCmp2DmTLEC98OiA4Wj2vh64MmKeGFzhYEKLIZrY5Y////8aK0Lo/74pwAAADC3gTsPo+AYLLsI3iIfGh4QOAjnDQqsxRkMFkWEz3qozHxEROZQMyhMUMLMID1qOPSyh905E4zuJ28z5f53m/7zJhLNuWCio5iFAAAAQDuAAAIzEmwqPNhAopACH/+0DE9YBK2Fcn7ftoYT2K5T2/bUQIjhoTGnAcW8BAUTBnFENDifIyUw9jqQzIjlhXGUtYM12jrxBeY4FB89f07ljlz///9qrZ0kVB7asQAAAAwHcL8H/ZQhmglJCRBKbESlSZNtjjTREwygTDdjLIM+wD46kNM+BDFwcEgaExfbPIMl78JFhYMMkNGu02OWOX/+v6xmFUD1sAx796eIAAAAML/0AALVmXQlvjRBAqUDiBl5gMRv/7QMTygEnYVynte2hhKYrlvb9pRERMhgRArGB6LCZaFWpisiImwnGPPmEEFxER1+OvLaSNrkTDNYlhzf71vX/vXWN0exjKCFAIvCtyGiEAAAEBfgarvoytNAOTJPixowN8yF4/Uk1z0wexFDSyiWMpEM48TMzIZXrclSsScmfrxBaalIeec6z3Hv////tFPIvcbRVoUAAACQXFAAAx1KYlMioMqFWfmSrGdiGI+BSYK4B5heBH//tAxPYASSBVLe17SGEzCuU9v2lEG3CmgZ0QORzY6Z0FGKhIFA0EjA24K3SJ5VvDgIZkNOrTY2scv/7W9NFsWfVlHlQAAAFCfhZ0jvrEjaEAyHoEg5TMNQTmy4ZUjARFbMayokwtxCzITDAmwAEQUTPYo98VpIbTkS/MIdmN/jl///O+9dFxLwWvb+h4YQAABA34QAAyuwQ6bwIbJ8CQUZ8bmUKp5SUZ4emEOHIagjkhlchUHqT/+0DE+4BJjFUp7XtIYT0KpP2/bUSgJ0lg1RcrOnZt08QYG4ptQEH8+zlj3n6/sdk1QquQ/vaYAAAAkJwBzsggd5DBw0YDESzCzoRnBzReYyImDsEcaZqaRlBA4HlMmgCGJAl/1AGtvoxKtBqqCjQKeRXLlrHL//9/Q0R3gwAABgn4AAAxrVY8vEwwKMBIgcEmPlph6odermCrQwKeYKlFIgEBGJAhMgwAlYnmp583tpI2uRVcdP/7MMT+AEooVynte0hhGIplPa9pRI02P45Y//8y+7Rfpha1DyoAG/AzsP+ux/yQCS3LaGWBQISTu0wyArMIcK41LFnjLLB8MG4BUMBCQgXwvFwnRl9O+iVY0APYiu1qH3lWTjXqXYlxAAAIC/hAACmpYeclyiEVRfR9GgogMzhjYw8nMGQLA0Q1qDI0CGOuhM0IMKBQlqkcuGGnVP/7QMT1gEnoVSfte2hhJwrlPb9pRIDWAbsPMJD37WPf///+XvN2xT+hpcgCfgarsoTnUAEQaSAYFAwYLiI0OqTSVSMAoTsxFZnzCqDxMAMEIkATQmLUUZajClwXpexAT2ALS8jRS9VSRrQRxqWZUQAABwHAAAAlMqjLvSkvsukBDgugKqQ+JczQkwcwYjSQOEMnEEIwXgASIDIvwvBorxQDK6d/FbyCADSf+9ZxyXiSANeFupE3//swxPmASVBVKe37SiEViqV9v2lEQRvRLGBJfYVHwKLnIlxkpqYMwcRobuRGRQFgdVeZocYcKXfTAa+/jzVImtCGh5TRd+1whqxPOIT+hWdiAAAIC/hAADvL9m+LAQKODlpkgBUUnYDAmEYEwkJj8x2mI8G6YDIHQWAPUMbxizawMvy9fnRawD8rI0UvXmT6ptP9LRBgAAEh+ANb//swxPUBSSxVKe37SikJCuU9v01cuUMFEIJDmMBBIUWsBdkFVTBzAuNH4gQyZQFhILkiA3L0K2NHeqCXrp38R7HABBl6TW+cdKrekAAcb8AAAc7SS+kQlogl8xAmQ0HOeauZgoB4GcC8kY4gXRw2JkhxhQaD6dDT38b6pK2AS4SG3u/3///7z7lvUtWoDM8GAAAQGvCxwryhsoQM//tAxPKBSThXK+37SiEQCuU9v0VciMPCAERlwkRHIgpj6UYJAl5mAygmNUHKevhhHrac1ezJX6V5jWgt8RI+e5+OW/13//V+pQCBC399BnMAAAkPwEAAP/uE+QDQyQAEKIInC0AmCLBtGisBIPJNjQWAkBmGAAK2MzgiDXxtxhlcQYRj/teT/Yef/oZ4IAAAgB+B+8KeIGFAiIQjWUES+IDsBdeYFQbBkztpGJYFIYEoFJgCAFH/+zDE/AFIIFMr7XoK4QYIZT2/aURp1B1qOvFGhXJWyg3AkW/11S29E0l4lAAACR/AAAA/XModLMhUov6ZYgBiGJzJkMDIKsyXVhTFGB9MCUBgtq7UZd5+Y0ySrUgMohmz+z99U2H0A+4H/nUmxwQXuYjCKb8jwfwQBgYOoFJpYDwmTyBCAgwAcB2CgCEvGBvBBbSe2IfgBLzH/Zb/+yDE/gBIjFMp7XoK4PMKpX2vNVxvn9HtNJ4XV4QAAAcBwCAAP5bvPcWTCxV2DEChA3FYQJlmBMJEZIMdRiIBvHD+YigBDRTT4ZvAjUsKd2KdQXD//////vas9O//ezuggABQD8D96uxAQBYGEAsMJonHeCmJQGCIFOZgKtZjPA8m//tAxPOASHxXKaz7SiEbCqT9v2VEBqAsDgCW2iLlP7GlLJmUMjMQfn/1Z0+zlWmDAAAIL/gAAD+zkXhBCiHQUJXIWcWJnYRi2JJ+hX5v6G5iUAgKCctYpgyt9ImOGi40ASBq923qzp+ilK1eDEAAIEfAfq7MNzBw4KAAgUFRTbnlGA2KYBQjhinxhGEQG0YBIHYIAQLPp1rMaHCFxap30JMHSr/U6iabMF+a6gaSAAAJIcBAAD//+yDE/oBHsFcr7PhrIP4KpX2vNVz7hD5qehkBkpTg0KYx54YLATZnUqPmPwDiYI4CQQAyx963CdmGmWblDpmoCOP/92KzxT/6AZ0IAAILfBf+W5ouYFQ5iBRhhRjipXCNIUMHEIs0hkqTJdBtO4WM6FAQxCQsO4D7uThdoJIhBZ7///swxPaBR3BVLez6CuD2CuU1jw0sd////fm7+I68v/pqeIUwAAk/+AAAP3hXmEDwQGNRGCCCDiIgcjJQrjAPWuBoQQQ9BIAemLjGwQpaFWkmTBNih0tGuvzqtVIO5gAAEEOAv/nbI4DkShxAClHOabqRguA6meOgCZAgKJgkgDCwEKk25uk+sScjdSJmgJE/+1iuv/6KB3UgAAkx//sgxP2ASFRVJ+17KiDxiqV9rzVcwEAAP/OpNiACmYAUKiLERPxocYIYPJmIIVmMmC6YGwCACAXLiLCM7fyVtdwzlBOA4Hv+jOnP/0g0KAAAOg/w/9bphoYAGA5YKFgBM7oAB+YBYgBh6P8GEqGEAAMyUApNNp7HXOhLn97g8aJ9rv/7MMT0gEeYVSvsdaqhA4qk/a81XX/3QIjktclnbnFfqvsHgwAACEH4AAA/9Z0g4SksjqncIRDkJM8IxMD89Rnc3CCcIHomBVWN03qiMehjeFcuAnSf/XOnnzlYMxgAAEGN8P/eqqPBedFRAmKlHmmZUxgmhdmbkv2Y4YR4HARAZESAEAC4QPnGYIOKVQTJgyDST3/zp73Hb2ZEGv/7MMT5AEfIUynsearhEArk/a9pRNUIpjAAGGHHYAA/+4RcHFAg8skaBZgTmuYFnTALCWMRhPQwmwbjACAVS2eOFt7A0VG/WNYA/mzf+dPf7lVUD/MAD0fgf/eaHAyUICOiFwxSRcwMqMWAdPt2NN9gLGiOIggRzYG9EEx4mUExwAny/9dzEs5iMH/SB5lAAAlBuAAAP/mcULuCR//7IMT7AEdcUy3s+mog5oplPZ81XAMIMlERUGcSYDBgThImRUmiYh4NpgPAKAIANFRdjjw5L21sZ3EgWLf/Weo2oB3QAABlPuF/7y2mM0AFGas3gaICdMBsJoxpFEDDpBwMBABVBNAMKbV+oq3/ctlYWb636vPaFWf0VQeFEAAIYcD/+zDE9wBHtFMr7Hmq4QmK5P2fFWUgAD/zqU5AMZIAFpFItjTilxQUgbhwl2g0Q4sDiG7A3Qj8kIi0Ex2A4Ef+vLA9/+8AlTAACFH2f//3AgguOPQCIEcBQpBEBgPhVmPQsWYcoQIHbgAIwtAEoClx2E+NFBMwNw9Vv+7JFRvcR9zCigeVQAAYTfgAAD/1nWBQgYM0mDiHxoKYZun/+yDE+oBHNFcr7PWq4QQK5P2fUUWBaEsZFSgBiZg3GBAAmXif2NNdd6HRg3pmIpvsr9ZwsQ63J58wHqQA+14H//8HQUjAKik2YKgwOB9zFgHj7dljfAGAcR4YEBfNc7SIDjkq7rOILCY/xD7eg3+06gN1A+QAPw/BAAH//4qaJ5j0//swxPOAR6RXLez5qqDjCuU1nrVVGqJDAcYp4wCwpTFQVlMI0H0DNoBIQxAGqBOY0CJjzoF8QVQ/12MC0LzBFSGfuBoUAACdB8F//hPhcTBQqxyQocRuNmzA7COMqhLwxdwZjAsAPCABnlbsu1nTsiHepoRP/1NGA1v2P/l1BqRgABiB+AAAP/9yQRzVQTvLml8icAQcwyCg6JeI//sgxPwAR5hVK+z5quDhiuV9jzVc1KB4FCmHAInWsO4ENyiVb5qOJ0Xu//SCEve4WlwCXIQAZr//7zFEryIKmQqIqlJLCMXzHLZzBcRRQBl5uA7kDyCjHRqA4wT04//nGQCmQAAYjcBAAD//6cGwEDQC4RNMyweoyJMMRaOWtCNRw//7IMT3gEbgVSnsdaqg9YrlPZ9NRMMJABQOeyCH1hqUjnXWagS4/+1qicAE//SAPCiAA8D8L//+rBggoGvhyANhCgBnlmGQiHQdSGoQaGE4AhACJhs7diNygllZEBGEbfqyozyUCfoVAIlzACmh+AAAP//45oGGB1JrnGS4axZDgSD/+zDE84BHtFcp7HmqqOMK5PWeiWWqAMbMAg9KoBM/fR+Hvg6jIzOxJh3Uv/zn0AEMYABPHwt0GXQMaAcYMITkAFJheHRyVMBp2EQOEVEptG4N1faIl99AJ0lV+7LKnk0sJUIAh0EACIH4QAA6pWXkBoCoMKcoLGBIGmEgmHC9yGggdGDYBlvFB3LfyN0hLOjMgyHv+qVARBZQ3/T/+yDE+4BHmFUprHpqIOsK5P2PKVQAUykAFE+sNhE1AbQRQDMm2IQeEAqmJuRmHAeiMAmixCBHuhM8LGsPgFzf/HnqAIUxAAiNuAAANKHKGoIkHTAAA1bAMDJhSDhxIwxpGBQsHqMTaRCSzVUbujkABr9b7yhfGAGMKgEQwgAM4vA///sgxPYAx1hXK+x0SyC8CqX5jrVU//BL8xCPKR0iVSFBjqYPC8b168ZzCMYLgOXEUHct3JfSE1aBq3/yhf7tnwK6AIcwABaBwCAAP//xWqXiNBVJAFiE8LwMBB1M2f/MiBTAIFKqwRIIGisuINj4B5xv/lBew7/6QCHQQAVfcB7Vmf/7IMT3gEdEUynsdaqg5IplPZ61VClJQcrCAAOHAISBpiMAH8FsHgYmGKebTH0gugoV5Al/ulhgbd/9FQCJUQA3gfgAAD//8mHgAhnC10YWXICrTAoSjUG2DIoNjAUAUxGdqDsEdeHCXQCrf59UF+qLT4BLoQArxgu1dRZ1dwNAYAD/+yDE9ADGfFUv7PWqoM8KZTkutVQCCQUMAA/MxaBMcgrLbNZrPKtZkrvCnOD//SGxRbVKAHdiACaBxkAAPWLoJCCFh0g5Ap4VQiG564Fi23IhIqNxGsQHHKFeQQq36EuG/y890AEQxgAu/XHTUEgHLkigJhUCASEoAEIzhp4xSDAs//sgxPaAxyRTKeB1o6C0iqW5Dp0c+uRy3fik/YFvFW/+oOkAh1MAR3HwAAA9rKXxZVAUWuAQGmAoOGAwbmeMgmRARg4Amu00Mted2HhTx72/WRQ2pIA8QYATN7C8DB4TcCFIK0dMIFBhkAnnluAs+LCBSbiNYfeUTZvQz/zGKh6JAP/7IMT5gEbcVyngdOOg0ork/Y6pVWhyACRh+EAAPk+HuBXAOQb6pUMgiIA4MiZOMIAmRvaQ/7vwJI7D+X/7jQ2N1KH/pAHlSADZ///92S2RsmXWARmEmFBggVnDfWaWDIYBmmz0df6Myonixv+7BMNqAHl0ADhhwAAAPjoBCIDoQ9L/+yDE+gBGyFcn7HTqoMCK5TwOFHTMt+YQABgkCnIG2aJAIsBGTw41h25RNiLs9v+W4WPKgEXBASMHyTBYAEzF+QACWkFgAkAaMU3gYByO7cIbfuESeif//bBuAJp0AWeR+GAAOQCiEFAdAMYCEJymAgQIBTm90FTqNTyz7xulDMST//sQxP0AxsRVKex06qC5CqV4DpR0lFMx/+DfR/6ACKdAAwbbhbfRAWFAZoreCwGYIBAEHPa7TXwNJBx4cciG6Sv9uvruD1rRA/6aAHhBAkUB8AAAPtPKrqBVKWxJ2koeBOOMAhBD1sH/+yDE9ADGHFcp6XCqoKwK5TgOlHQTfuDpPOv//yQvNAE0yAKgA3D5AKewgB2vJjIUlri4Jy82GSqQT2z8Bx6UzX//4d3Lp/laAGiVAjUB8CAAPqNLYA64gBBe8wMEASCzWkDMjgUIBC63IfyH6Snb//M8LHNSpaf6QB4YwNWC/gdt//sQxPyAxkRVKeB0o6CuiqT5Ph0dOKnUy1DFQIYA46FjBVaMKgoQAFn0Tgd7ZFOv//W8JitvVoZRVQB6lwNgAfgAAD5lZSCFYYOBIGgJUpqfWSPbSIU1aLvvBkzNf//hYq8u9lQA01D/+yDE9wDGGFcp6HSo4LEKpPmOFVU4D/CNu46y+EPTBhxLc0aLCB9MB34w5EPyy3//+DGo/+kAaZQEcAHAAAA/J3VjImlkWlCgCOgRimgBiIu64VDJ3lgaW//+yiYIANDoBKAD8D7sGN1dJTaHVRL9PmXK2SbL2S+G45duf/+aJgl8//sQxP8AxgRVKelwpyibCqW5Pgjk9mX4KgBohgRgAcAAAD8I3AkDPsyMQAyZZm0iEA6KjW38fyH5y3//64ZWAGeXBYAB+H+VLGlSlqUygYGqHGJQAcLIAXKpZc/MWpf//LhknuDBP9H/+xDE/QBF8FMt4GxDoLQKZTwNiHQAVocDcAH4QAA///93KF4mJLNIg72B44iYKvgSXu3EJup7sFaAQLKAU5+kAZ5cGcAG4X1bsQMyJeYwEYWZK+w9DBlb+Q5I5y3//+gZsVp/QgAHiv/7EMT4AET8VSngcKOgooplfA2IdAaAAcYAADGmf1lIBCGGMtyMRAGgSGr9Wa1LTUv//mcYGIj67a0gANFBEgA/A1utaWYX7pAdpVgstkjvxuUV6n//6DJydNVMQU1FMy4xMDBVVVVV//sQxPkARghXJ+Bwo6CziqT8DhR1VVVVVVVVAAeKCYABwAAAO42okoqQFQWDJY6hwZnDAcHjn//63GBloAB4kGgAHwf5WaVrymMqCimhNrPcIUy///QENUr/0kxBTUUzLjEwMKqqqqr/+xDE84FFXFUr4GijoJCK5bwNiHSqqqqqqqqqqqqqqqqqAABoB4AB+AAAPt4dbwAyPAk6gfv3l6f/9MKHH0pWUAABXCGABcF/0iiPxZApZOjPFEuXbwTvS38rTEFNRTMuMTAwVVVVVf/7EMT1gET8VSngbKOgnQrk/A0UdVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVAABmCGABxiAAM1s9sPhNmq5RK///aogAX8sffpAACMYBge8AAKVgGjv///wX/9BMQU1FMy4xMDCqqqqq//sQxPcARMBXKeBso6ijiuU8DZR0qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqoAAQQACAAAAf+ecoBo1OV54U1IBAFBhQSf/4iBqkxBTUUzLjEwMKqqqqr/+xDE+QBFWFcn7QEQoJOK5TwdFKyqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqTEFNRTMuMTAwqqqqqv/7EMT6gEUMVyngaKVgfwqlvAwIrKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq//sQxPYARDBXK+BkpSh5iuV8DAikqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqr/+xDE8oBD2Fcp4DynIGiKZP0gChSqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqv/7EMTtgEOQUyfgPObgSYpjcAeJCKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq//sQxOSAQlxTHaUArugmg6HUAIkEqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqr/+xDE1gPAAAH+AAAAIAAANIAAAASqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqg==";
function boxBellBytes() {
  const raw = atob(BOX_BELL_B64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
}
const BOX_LID_OPEN_MS = 2250;
let boxBellBuffer = null;
let boxBellLoading = null;
let boxBellSource = null;
let boxBellTimer = null;

function loadBoxBell() {
  if (boxBellBuffer || !audioCtx) return Promise.resolve(boxBellBuffer);
  if (!boxBellLoading) {
    boxBellLoading = Promise.resolve()
      .then(() => audioCtx.decodeAudioData(boxBellBytes()))
      .then((buffer) => {
        boxBellBuffer = buffer;
        return buffer;
      })
      .catch(() => null);
  }
  return boxBellLoading;
}

function ringBoxBell() {
  if (!soundOn() || !audioCtx || !boxBellBuffer) return;
  const source = audioCtx.createBufferSource();
  const gain = audioCtx.createGain();
  source.buffer = boxBellBuffer;
  gain.gain.value = 0.203;
  source.connect(gain);
  gain.connect(audioCtx.destination);
  source.start();
  boxBellSource = source;
}

export function stopBox() {
  clearTimeout(boxBellTimer);
  boxBellTimer = null;
  if (boxBellSource) {
    try { boxBellSource.stop(); } catch (error) { /* already ended */ }
    boxBellSource = null;
  }
}

export function playBox() {
  if (!soundOn()) return;
  unlockAudio();
  if (!audioCtx) return;
  stopBox();
  loadBoxBell().then(() => {
    boxBellTimer = setTimeout(ringBoxBell, BOX_LID_OPEN_MS);
  });
}
