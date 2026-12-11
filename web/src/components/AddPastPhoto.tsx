// fill in a day after the fact: pick a photo from the camera roll, choose a
// film look, preview the print, add it to the album.

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { addPhoto, loadPastDay } from "../lib/api";
import { printDate } from "../lib/dates";
import { FILMS, FILM_ORDER, cropFile, develop, makePrint, toJpeg } from "../lib/film";
import type { Booth, Film } from "../lib/types";
import { PrintImage } from "./Print";
import { Segmented } from "./Segmented";

const FILM_KEY = "booth.film";

export function AddPastPhoto({ booth, date, onAdded }: { booth: Booth; date: string; onAdded: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [original, setOriginal] = useState<HTMLCanvasElement | null>(null);
  const [film, setFilm] = useState<Film>(() => (localStorage.getItem(FILM_KEY) as Film) || "warm");
  const [dateStamp, setDateStamp] = useState(true);
  const [print, setPrint] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // re-develop the print whenever the photo, film or date choice changes
  useEffect(() => {
    if (!original) return;
    let cancelled = false;
    setBusy("developing…");
    (async () => {
      const printed = await makePrint(develop(original, film), dateStamp ? printDate(date) : null);
      const blob = await toJpeg(printed, 0.9);
      if (cancelled) return;
      setPrint((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { blob, url: URL.createObjectURL(blob) };
      });
      setBusy(null);
    })();
    return () => {
      cancelled = true;
    };
  }, [original, film, dateStamp, date]);

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    try {
      setOriginal(await cropFile(file));
    } catch {
      setError("couldn't open that photo. try another one.");
    }
  }

  async function add() {
    if (!original || !print) return;
    setBusy("adding…");
    setError(null);
    try {
      const day = await loadPastDay(date);
      await addPhoto({
        day,
        userId: booth.userId,
        film,
        dateStamp,
        original: await toJpeg(original, 0.92),
        print: print.blob,
        width: original.width,
        height: original.height,
        takenAt: day.ping_at,
      });
      onAdded();
    } catch (err) {
      setError((err as Error).message.toLowerCase());
      setBusy(null);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18, marginTop: 24 }}>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={pick} />

      {!original ? (
        <>
          <p className="muted center" style={{ margin: 0 }}>no photo for this day yet.</p>
          <button className="button" type="button" onClick={() => fileRef.current?.click()}>
            add one from your camera roll
          </button>
        </>
      ) : (
        <>
          <div style={{ width: "min(280px, 72vw)", minHeight: 200 }}>
            {print ? <PrintImage src={print.url} alt="preview of the print" /> : <p className="spinner">developing…</p>}
          </div>
          <Segmented label="film" value={film} onChange={(f) => { setFilm(f); localStorage.setItem(FILM_KEY, f); }} options={FILM_ORDER.map((f) => ({ value: f, label: FILMS[f].label }))} />
          <Segmented
            label="date stamp"
            value={dateStamp ? "on" : "off"}
            onChange={(v) => setDateStamp(v === "on")}
            options={[
              { value: "on", label: "date on" },
              { value: "off", label: "date off" },
            ]}
          />
          {error && <p className="error" role="alert">{error}</p>}
          <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 4 }}>
            <button className="button" type="button" onClick={add} disabled={Boolean(busy) || !print}>
              {busy ?? "add to album"}
            </button>
            <button className="button button--quiet" type="button" onClick={() => fileRef.current?.click()} disabled={Boolean(busy)}>
              choose another photo
            </button>
          </div>
        </>
      )}
      {!original && error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
