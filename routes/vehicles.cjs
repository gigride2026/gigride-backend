const { validateVehicleCatalog } = require("../utils/vehicleCatalog.cjs");
const express = require("express");
const router = express.Router();

const { supabaseAdmin } = require("../utils/supabaseAdmin.cjs");
const authMiddleware = require("../middlewares/auth.cjs");
const { decodeVehicleVin } = require("../utils/vinDecoder.cjs");
const { normalizeVehicleFeatures } = require("../utils/vehicleFeatures.cjs");


const { requireOwner } = require("../middlewares/staffAuth.cjs");

// GET /api/vehicles/mine
router.get("/mine", authMiddleware, async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from("vehicles")
      .select("*")
      .eq("host_id", req.user.id)
      .not("status", "in", '("deleted","cancelled")')
      .order("created_at", { ascending: false });

    if (error) throw error;

    return res.json({ vehicles: data || [] });
  } catch (error) {
    console.error("Host vehicle lookup failed:", error.message);
    return res.status(500).json({
      error: "Unable to load your vehicles."
    });
  }
});

// GET /api/vehicles/mine/:id
router.get("/mine/:id", authMiddleware, async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from("vehicles")
      .select("*")
      .eq("id", req.params.id)
      .eq("host_id", req.user.id)
      .neq("status", "deleted")
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      return res.status(404).json({
        error: "Vehicle not found."
      });
    }

    return res.json({ vehicle: data });
  } catch (error) {
    console.error("Private vehicle lookup failed:", error.message);
    return res.status(500).json({
      error: "Unable to load vehicle."
    });
  }
});

// GET /api/vehicles/admin/all
router.get("/admin/all", authMiddleware, requireOwner, async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from("vehicles")
      .select("*")
      .not("status", "in", '("deleted","cancelled")')
      .order("created_at", { ascending: false });

    if (error) throw error;

    return res.json({ vehicles: data || [] });
  } catch (error) {
    console.error("Owner vehicle lookup failed:", error.message);
    return res.status(500).json({
      error: "Unable to load vehicles."
    });
  }
});

// POST /api/vehicles/decode-vin
router.post("/decode-vin", authMiddleware, async (req, res) => {
  try {
    const vehicle = await decodeVehicleVin(req.body?.vin);
    return res.json({ vehicle });
  } catch (error) {
    if (error.isAxiosError) {
      return res.status(503).json({
        error: "VIN decoding service is temporarily unavailable."
      });
    }

    return res.status(422).json({
      error: error.message || "Unable to decode VIN."
    });
  }
});


// GET /api/vehicles?status=available&city=Atlanta&q=jeep
router.get("/", async (req, res) => {
  try {
    const { status, city, q } = req.query;

    let query = supabaseAdmin
  .from("vehicles")
  .select("id,host_id,make,model,year,trim,city,state,photos,image_url,status,created_at,daily_price,daily_rate_cents,weekly_rate_cents,monthly_rate_cents,daily_miles_included,weekly_miles_included,monthly_miles_included,overage_rate_cents,allows_unlimited_miles,unlimited_miles_price_cents,insurance_required,insurance_enabled,insurance_protection_fee_cents,cancellation_policy,is_test_vehicle,turnaround_minutes,minimum_advance_notice_minutes,timezone,transmission,fuel_type,drive_type,body_type,engine_size,engine_cylinders,seating_capacity,exterior_color,features")
  .eq("is_test_vehicle", false)
  .order("created_at", { ascending: false });

    
    if (status && String(status) !== "available") {
      return res.status(400).json({
        error: "Only available vehicles can be publicly retrieved."
      });
    }

    query = query.eq("status", "available");

    if (q !== undefined) {
  if (typeof q !== "string") {
    return res.status(400).json({
      error: "Invalid vehicle search term."
    });
  }

  const search = q.trim();

  if (
    search.length > 80 ||
    (search && !/^[a-zA-Z0-9 .'-]+$/.test(search))
  ) {
    return res.status(400).json({
      error: "Invalid vehicle search term."
    });
  }

  if (search) {
    const term = `%${search}%`;
    query = query.or(
      `make.ilike.${term},model.ilike.${term}`
    );
  }
}

    const { data, error } = await query;
    if (error) return res.status(400).json({ error: error.message });

    return res.json({ vehicles: data || [] });
  } catch (e) {
    console.error("GET /api/vehicles error:", e);
    return res.status(500).json({ error: "Server error" });
  }
});

// POST /api/vehicles
router.post(
  "/",
  authMiddleware,
  async (req, res, next) => {
    const flag = req.body?.is_test_vehicle;

    if (flag !== undefined && typeof flag !== "boolean") {
      return res.status(400).json({
        error: "Invalid test vehicle flag."
      });
    }

    if (flag === true) {
      return requireOwner(req, res, next);
    }

    return next();
  },
  async (req, res) => {
  try {
    const {
  make,
  model,
  trim,
  year,
  daily_price,
  weekly_rate_cents,
  monthly_rate_cents,
  city,
  vin,
  license_plate,
  plate_state,
  verification_status,
  vin_decoded,
  vin_decode_source,
  exterior_color,
  features,
  photos,
  image_url,

  insurance_required,
  insurance_enabled,

  daily_miles_included,
  overage_rate_cents,
  allows_unlimited_miles,
  unlimited_miles_price_cents,
  turnaround_minutes,
  minimum_advance_notice_minutes,

  status,
  is_test_vehicle,
} = req.body || {};

    // 🔐 Authenticated by authMiddleware
    const hostId = req.user.id;

    // ✅ Required fields
   if (!make || !model || !year || daily_price == null || !city) {
      return res.status(400).json({
        error: "Missing required fields",
      });
    }

    // 💵 Server-side pricing validation
    const daily = Number(daily_price);

    if (!Number.isFinite(daily) || daily < 35 || daily > 200) {
      return res.status(400).json({
        error: "Daily rate must be between $35 and $200.",
      });
    }

    const dailyRateCents = Math.round(daily * 100);

    const requestedWeeklyRateCents = Number(weekly_rate_cents);
    const requestedMonthlyRateCents = Number(monthly_rate_cents);

    const weeklyRateCents =
      Number.isFinite(requestedWeeklyRateCents) && requestedWeeklyRateCents > 0
        ? Math.round(requestedWeeklyRateCents)
        : Math.round(daily * 7 * 0.85 * 100);

    const monthlyRateCents =
      Number.isFinite(requestedMonthlyRateCents) && requestedMonthlyRateCents > 0
        ? Math.round(requestedMonthlyRateCents)
        : Math.round(daily * 30 * 0.75 * 100);

    const includedMiles = Number(daily_miles_included ?? 250);
const overageRateCents = Number(overage_rate_cents ?? 25);
const unlimitedMilesPriceCents = Number(unlimited_miles_price_cents ?? 0);

if (
  !Number.isFinite(includedMiles) ||
  includedMiles < 0 ||
  includedMiles > 1000
) {
  return res.status(400).json({
    error: "Daily included mileage must be between 0 and 1000 miles.",
  });
}

if (
  !Number.isFinite(overageRateCents) ||
  overageRateCents < 0 ||
  overageRateCents > 500
) {
  return res.status(400).json({
    error: "Mileage overage rate must be between $0.00 and $5.00 per mile.",
  });
}

if (
  !Number.isFinite(unlimitedMilesPriceCents) ||
  unlimitedMilesPriceCents < 0 ||
  unlimitedMilesPriceCents > 20000
) {
  return res.status(400).json({
    error: "Unlimited mileage price must be between $0 and $200 per day.",
  });
}

    // 👤 Verify host profile is complete
    const { data: profile, error: profileErr } = await supabaseAdmin
      .from("profiles")
      .select("full_name, phone, avatar_url, city, identity_status, identity_verified")
      .eq("id", hostId)
      .single();

    if (profileErr) {
      return res.status(400).json({
        error: profileErr.message,
      });
    }

    if (
      !profile?.full_name ||
      !profile?.phone ||
      !profile?.avatar_url ||
      !profile?.city
    ) {
      return res.status(403).json({
        error:
          "Complete your host profile before listing a vehicle. Full name, phone, profile photo, and city are required.",
      });
    }

    const isIdentityApproved =
  profile.identity_verified === true ||
  profile.identity_status === "verified";

if (!isIdentityApproved) {
  return res.status(403).json({
    error: "Identity verification is required before listing a vehicle.",
  });
}


    // Independently validate and decode the submitted VIN.
    let decodedVehicle = null;

    if (vin && String(vin).trim()) {
      try {
        decodedVehicle = await decodeVehicleVin(vin);
      } catch (error) {
        return res.status(error.isAxiosError ? 503 : 422).json({
          error: error.isAxiosError
            ? "VIN decoding is temporarily unavailable. Please try again."
            : error.message
        });
      }
    }


    
const turnaroundMinutes = Number(turnaround_minutes ?? 240);
const minimumAdvanceNoticeMinutes = Number(
  minimum_advance_notice_minutes ?? 1440
);

if (
  !Number.isInteger(turnaroundMinutes) ||
  turnaroundMinutes < 0 ||
  turnaroundMinutes > 10080
) {
  return res.status(400).json({
    error: "Invalid vehicle turnaround time.",
  });
}

if (
  !Number.isInteger(minimumAdvanceNoticeMinutes) ||
  minimumAdvanceNoticeMinutes < 0 ||
  minimumAdvanceNoticeMinutes > 43200
) {
  return res.status(400).json({
    error: "Invalid minimum advance notice.",
  });
}


let catalogVehicle = null;

if (!decodedVehicle) {
  try {
    catalogVehicle = await validateVehicleCatalog(make, model, year);
  } catch (error) {
    return res.status(error.isAxiosError ? 503 : 422).json({
      error: error.isAxiosError
        ? "Vehicle catalog is temporarily unavailable. Please try again."
        : error.message,
    });
  }
}

const vehicleFeatures = normalizeVehicleFeatures(features);

    // 🚗 Vehicle payload
    const payload = {
  host_id: hostId,

  make: decodedVehicle?.make || catalogVehicle.make,
  model: decodedVehicle?.model || catalogVehicle.model,
  trim: decodedVehicle?.trim || (trim ? String(trim).trim() : null),
  year: decodedVehicle?.year || catalogVehicle.year,

  daily_price: daily,
  daily_rate_cents: dailyRateCents,
  turnaround_minutes: turnaroundMinutes,
  minimum_advance_notice_minutes: minimumAdvanceNoticeMinutes,
  weekly_rate_cents: weeklyRateCents,
  monthly_rate_cents: monthlyRateCents,

  city: String(city).trim(),

  vin: vin ? String(vin).trim().toUpperCase() : null,
  license_plate: license_plate
    ? String(license_plate).trim().toUpperCase()
    : null,
  plate_state: plate_state
    ? String(plate_state).trim().toUpperCase()
    : "GA",

  verification_status: decodedVehicle
    ? "pending_verification"
    : "not_submitted",
  verified_at: null,

  vin_decoded: Boolean(decodedVehicle),
  vin_decode_source: decodedVehicle?.vin_decode_source ?? null,
  vin_decoded_at: decodedVehicle?.vin_decoded_at ?? null,
  transmission: decodedVehicle?.transmission ?? null,
  fuel_type: decodedVehicle?.fuel_type ?? null,
  drive_type: decodedVehicle?.drive_type ?? null,
  body_type: decodedVehicle?.body_type ?? null,
  engine_size: decodedVehicle?.engine_size ?? null,
  engine_cylinders: decodedVehicle?.engine_cylinders ?? null,
  seating_capacity: decodedVehicle?.seating_capacity ?? null,
  exterior_color: typeof exterior_color === "string"
    ? exterior_color.trim().slice(0, 50) || null
    : null,
  features: vehicleFeatures,


  photos: Array.isArray(photos) ? photos : [],
  image_url: image_url ? String(image_url) : null,

  insurance_required: Boolean(insurance_required),
insurance_enabled: Boolean(insurance_enabled),
insurance_provider: insurance_enabled
  ? "abi"
  : null,
insurance_protection_fee_cents: insurance_enabled
  ? 399
  : 0,

  daily_miles_included: includedMiles,
overage_rate_cents: overageRateCents,
allows_unlimited_miles: Boolean(allows_unlimited_miles),
unlimited_miles_price_cents: allows_unlimited_miles
  ? unlimitedMilesPriceCents
  : 0,



  status: "available",
is_test_vehicle: is_test_vehicle === true,
};

    const { data, error } = await supabaseAdmin
      .from("vehicles")
      .insert([payload])
      .select("*")
      .single();

    if (error) {
      return res.status(400).json({
        error: error.message,
      });
    }

    return res.json({
      vehicle: data,
    });
  } catch (e) {
    console.error("POST /api/vehicles error:", e);

    return res.status(500).json({
      error: "Server error",
    });
  }
});


// PATCH /api/vehicles/:id/status
router.patch("/:id/status", authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body || {};

    if (!["available", "rented", "deleted"].includes(status)) {
      return res.status(400).json({
        error: "Invalid vehicle status."
      });
    }


    const { data: ownedVehicle, error: ownershipError } =
      await supabaseAdmin
        .from("vehicles")
        .select("id, status")
        .eq("id", id)
        .eq("host_id", req.user.id)
        .neq("status", "deleted")
        .maybeSingle();

    if (ownershipError) {
      return res.status(500).json({
        error: "Unable to verify vehicle ownership."
      });
    }

    if (!ownedVehicle) {
      return res.status(404).json({
        error: "Vehicle not found or unavailable."
      });
    }

    const { data: blockingBookings, error: bookingError } =
      await supabaseAdmin
        .from("bookings")
        .select("id")
        .eq("vehicle_id", id)
        .in("status", [
          "requested",
          "pending",
          "approved",
          "deposit_paid",
          "pickup_confirmed",
          "active"
        ])
        .limit(1);

    if (bookingError) {
      return res.status(500).json({
        error: "Unable to verify existing bookings."
      });
    }

    if (blockingBookings?.length) {
      return res.status(409).json({
        error: "Vehicle availability cannot be changed while an outstanding booking exists."
      });
    }

    const { data, error } = await supabaseAdmin
      .from("vehicles")
      .update({ status })
      .eq("id", id)
      .eq("host_id", req.user.id)
      .neq("status", "deleted")
      .select("id, status")
      .maybeSingle();

    if (error) {
      return res.status(400).json({
        error: error.message
      });
    }

    if (!data) {
      return res.status(404).json({
        error: "Vehicle not found or unavailable."
      });
    }

    return res.json({ vehicle: data });
  } catch (error) {
    console.error("Vehicle status update error:", error);
    return res.status(500).json({
      error: "Unable to update vehicle status."
    });
  }
});


// PATCH /api/vehicles/:id
router.patch("/:id", authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const body = req.body || {};

    const { data: existing, error: loadError } =
      await supabaseAdmin
        .from("vehicles")
        .select("*")
        .eq("id", id)
        .eq("host_id", req.user.id)
        .neq("status", "deleted")
        .maybeSingle();

    if (loadError) {
      return res.status(500).json({
        error: "Unable to load vehicle."
      });
    }

    if (!existing) {
      return res.status(404).json({
        error: "Vehicle not found."
      });
    }

    const payload = {};

    const textFields = [
      "make", "model", "trim", "city",
      "license_plate", "plate_state", "exterior_color"
    ];

    for (const field of textFields) {
      if (Object.hasOwn(body, field)) {
        if (body[field] !== null && typeof body[field] !== "string") {
          return res.status(400).json({
            error: `Invalid ${field}.`
          });
        }

        payload[field] = body[field]?.trim() || null;
      }
    }

    const limits = {
      year: [1980, new Date().getFullYear() + 2],
      daily_price: [35, 200],
      weekly_rate_cents: [1, 140000],
      monthly_rate_cents: [1, 600000],
      daily_miles_included: [0, 1000],
      overage_rate_cents: [0, 500],
      unlimited_miles_price_cents: [0, 20000],
      turnaround_minutes: [0, 10080],
      minimum_advance_notice_minutes: [0, 43200]
    };

    for (const [field, range] of Object.entries(limits)) {
      if (Object.hasOwn(body, field)) {
        const value = Number(body[field]);

        if (
          body[field] === null ||
          !Number.isInteger(value) ||
          value < range[0] ||
          value > range[1]
        ) {
          return res.status(400).json({
            error: `Invalid ${field}.`
          });
        }

        payload[field] = value;
      }
    }

    if (payload.daily_price !== undefined) {
      payload.daily_rate_cents = payload.daily_price * 100;
    }

    if (Object.hasOwn(body, "features")) {
      payload.features = normalizeVehicleFeatures(body.features);
    }

    if (Object.hasOwn(body, "photos")) {
      if (!Array.isArray(body.photos)) {
        return res.status(400).json({
          error: "Invalid vehicle photos."
        });
      }

      payload.photos = [...new Set(
        body.photos.filter(photo =>
          typeof photo === "string" && photo.startsWith("https://")
        )
      )];

      if (payload.photos.length) {
        payload.image_url = payload.photos[0];
      }
    }

    for (const field of [
      "insurance_enabled",
      "allows_unlimited_miles"
    ]) {
      if (Object.hasOwn(body, field)) {
        if (typeof body[field] !== "boolean") {
          return res.status(400).json({
            error: `Invalid ${field}.`
          });
        }

        payload[field] = body[field];
      }
    }

    if (payload.insurance_enabled !== undefined) {
      payload.insurance_provider =
        payload.insurance_enabled ? "abi" : null;

      payload.insurance_protection_fee_cents =
        payload.insurance_enabled ? 399 : 0;
    }

    if (payload.allows_unlimited_miles === false) {
      payload.unlimited_miles_price_cents = 0;
    }

    const previousVin =
      String(existing.vin || "").trim().toUpperCase();

    const nextVin = Object.hasOwn(body, "vin")
      ? String(body.vin || "").trim().toUpperCase()
      : previousVin;

    const vinChanged = nextVin !== previousVin;

    const identityChanged = ["make", "model", "year"].some(
      field =>
        Object.hasOwn(payload, field) &&
        payload[field] !== existing[field]
    );

    if (nextVin && (
      vinChanged ||
      (identityChanged && (
        !existing.vin_decoded ||
        !existing.vin_decoded_at
      ))
    )) {
      try {
        Object.assign(payload, await decodeVehicleVin(nextVin));
      } catch (error) {
        return res.status(error.isAxiosError ? 503 : 422).json({
          error: error.isAxiosError
            ? "VIN decoding is temporarily unavailable."
            : error.message
        });
      }
    } else if (
      nextVin &&
      existing.vin_decoded &&
      existing.vin_decoded_at
    ) {
      payload.make = existing.make;
      payload.model = existing.model;
      payload.year = existing.year;
    } else if (vinChanged) {
      Object.assign(payload, {
        vin: null,
        vin_decoded: false,
        vin_decode_source: null,
        vin_decoded_at: null,
        transmission: null,
        fuel_type: null,
        drive_type: null,
        body_type: null,
        engine_size: null,
        engine_cylinders: null,
        seating_capacity: null
      });
    }

    if (!nextVin && (identityChanged || vinChanged)) {
      try {
        const catalogVehicle = await validateVehicleCatalog(
          Object.hasOwn(payload, "make") ? payload.make : existing.make,
          Object.hasOwn(payload, "model") ? payload.model : existing.model,
          Object.hasOwn(payload, "year") ? payload.year : existing.year
        );

        Object.assign(payload, catalogVehicle);
      } catch (error) {
        return res.status(error.isAxiosError ? 503 : 422).json({
          error: error.isAxiosError
            ? "Vehicle catalog is temporarily unavailable. Please try again."
            : error.message,
        });
      }
    }

    if (
      vinChanged ||
      ["make", "model", "year", "license_plate", "plate_state"]
        .some(field =>
          Object.hasOwn(payload, field) &&
          payload[field] !== existing[field]
        )
    ) {
      payload.verification_status = nextVin
        ? "pending_verification"
        : "not_submitted";

      payload.verified_at = null;
    }

    const merged = { ...existing, ...payload };

    if (!merged.make || !merged.model || !merged.year || !merged.city) {
      return res.status(400).json({
        error: "Make, model, year and city are required."
      });
    }

    const { data, error } = await supabaseAdmin
      .from("vehicles")
      .update(payload)
      .eq("id", id)
      .eq("host_id", req.user.id)
      .neq("status", "deleted")
      .select("*")
      .maybeSingle();

    if (error) {
      return res.status(400).json({
        error: error.message
      });
    }

    if (!data) {
      return res.status(404).json({
        error: "Vehicle no longer available."
      });
    }

    return res.json({ vehicle: data });
  } catch (error) {
    console.error("Vehicle update error:", error);

    return res.status(500).json({
      error: "Unable to update vehicle."
    });
  }
});

module.exports = router;
