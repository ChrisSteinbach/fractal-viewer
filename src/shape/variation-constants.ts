/**
 * The numeric constants the variation maps share. Both dimensions import them
 * from here, so a floor or an angle cannot differ across the `w = 0` embed.
 */

/**
 * Small floor added to divisors that could otherwise be zero at the origin, so
 * every variation is total (never NaN/Inf) on finite input. A point that lands
 * exactly where a warp diverges is pushed to a large-but-finite spot, which the
 * chaos game's escape check then reseeds — far better than a NaN poisoning the
 * whole orbit.
 */
export const EPS = 1e-12;

/** flam3's own `EPS` constant. Kept separate because legacy `rings`,
 * `waves`, `hyperbolic`, `rings2`, `fan`, `cross`, `ngon`, `fan2`, `rays`,
 * `wedge_sph`, `butterfly` and `scry` put it directly into the authored
 * formula, rather than using the newer totality floor {@link EPS}. */
export const FLAM3_EPS = 1e-10;

/** 2π, for the julia family's branch sweep and its WGSL mirrors' shared convention. */
export const TWO_PI = Math.PI * 2;
