"use client";

import { useEffect, useState } from "react";

import { frameTop } from "../../lib/appFrame";
import { PHONE_PORTRAIT_QUERY } from "../../lib/mobileStage";

export interface TableViewport {
  readonly width: number;
  readonly height: number;
  /** A phone held upright: the phone table; otherwise the stage. */
  readonly phone: boolean;
}

function measure(): TableViewport {
  const width = window.visualViewport?.width ?? window.innerWidth;
  const height = (window.visualViewport?.height ?? window.innerHeight) - frameTop();
  return { width, height, phone: window.matchMedia(PHONE_PORTRAIT_QUERY).matches };
}

/**
 * The part of the window the Classic table fills. Measured when the table first draws (it only
 * ever draws in the browser, after the lobby), so a phone never draws the computer
 * table first and throws it away; then on every resize and turn.
 */
export function useTableViewport(): TableViewport {
  const [viewport, setViewport] = useState(measure);
  useEffect(() => {
    const update = () => setViewport(measure());
    const media = window.matchMedia(PHONE_PORTRAIT_QUERY);
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    media.addEventListener("change", update);
    return () => {
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      media.removeEventListener("change", update);
    };
  }, []);
  return viewport;
}
