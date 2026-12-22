import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ props: undefined as Record<string, unknown> | undefined }));

vi.mock("@vis.gl/react-google-maps", () => ({
  Map: (props: Record<string, unknown>) => {
    h.props = props;
    return null;
  },
}));

import { GoogleMapBackground } from "./google-map-background";

const render = (extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(GoogleMapBackground, { center: { lat: 1, lng: 2 }, zoom: 19, ...extra }),
  );

beforeEach(() => {
  h.props = undefined;
});

describe("GoogleMapBackground orientation", () => {
  it("pinTilt: tilt 0 and no tilt gesture, heading still free and applied", () => {
    render({ pinTilt: true, bearing: 40 });
    expect(h.props).toMatchObject({
      defaultTilt: 0,
      tiltInteractionEnabled: false,
      defaultHeading: 40,
    });
    expect(h.props).not.toHaveProperty("headingInteractionEnabled");
  });

  it("default: nothing is pinned", () => {
    render();
    expect(h.props).not.toHaveProperty("defaultTilt");
    expect(h.props).not.toHaveProperty("tiltInteractionEnabled");
    expect(h.props).not.toHaveProperty("headingInteractionEnabled");
  });

  it("fixedOrientation still pins both heading and tilt", () => {
    render({ fixedOrientation: true });
    expect(h.props).toMatchObject({
      defaultTilt: 0,
      headingInteractionEnabled: false,
      tiltInteractionEnabled: false,
    });
  });
});
