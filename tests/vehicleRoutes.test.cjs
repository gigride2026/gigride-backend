const assert = require("node:assert/strict");
const Module = require("node:module");

const handlers = new Map();
const databaseCalls = [];

let databaseHandler = () => {
  throw new Error("Unexpected database operation");
};

let decodeHandler = async () => {
  throw new Error("Unexpected VIN decoding operation");
};


let catalogHandler = async () => {
  throw new Error("Unexpected vehicle catalog operation");
};

const router = {};

for (const method of ["get", "post", "patch"]) {
  router[method] = (path, ...callbacks) => {
    handlers.set(`${method.toUpperCase()} ${path}`, callbacks);
  };
}

const mockSupabase = {
  from(table) {
    const call = { table, operations: [] };
    databaseCalls.push(call);

    const query = {};

    for (const method of [
      "select", "insert", "update", "eq",
      "neq", "in", "limit", "order", "ilike", "or", "not"
    ]) {
      query[method] = (...args) => {
        call.operations.push({ method, args });
        return query;
      };
    }

    query.single = async () => databaseHandler(call);
    query.maybeSingle = async () => databaseHandler(call);
    query.then = (resolve, reject) =>
      Promise.resolve()
        .then(() => databaseHandler(call))
        .then(resolve, reject);

    return query;
  }
};

const originalLoad = Module._load;

try {
  Module._load = function(request, parent, isMain) {
    if (request === "express") {
      return { Router: () => router };
    }

    if (request.endsWith("/supabaseAdmin.cjs")) {
      return { supabaseAdmin: mockSupabase };
    }

    if (request.endsWith("/middlewares/auth.cjs")) {
      return function mockAuth(req, res, next) {
        if (!req.user?.id) {
          return res.status(401).json({
            error: "Authentication required"
          });
        }
        return next();
      };
    }

    
    if (request.endsWith("/vehicleCatalog.cjs")) {
      return {
        validateVehicleCatalog: (...args) =>
          catalogHandler(...args)
      };
    }

    if (request.endsWith("/vinDecoder.cjs")) {
      return {
        decodeVehicleVin: (...args) => decodeHandler(...args)
      };
    }

    return originalLoad.call(this, request, parent, isMain);
  };

  require("../routes/vehicles.cjs");
} finally {
  Module._load = originalLoad;
}

async function invoke(route, options = {}) {
  const callbacks = handlers.get(route);
  assert.ok(callbacks, `Missing route: ${route}`);

  const req = {
    user: { id: "mock-host" },
    params: { id: "mock-vehicle" },
    body: {},
    query: {},
    ...options
  };

  const response = { status: 200, body: null };

  const res = {
    status(code) {
      response.status = code;
      return this;
    },
    json(body) {
      response.body = body;
      return this;
    }
  };

  async function dispatch(index) {
    const callback = callbacks[index];
    if (!callback) return;

    let nextPromise;

    await callback(req, res, () => {
      nextPromise = dispatch(index + 1);
      return nextPromise;
    });

    if (nextPromise) await nextPromise;
  }

  await dispatch(0);
  return response;
}

assert.ok(handlers.has("POST /decode-vin"));
assert.ok(handlers.has("POST /"));
assert.ok(handlers.has("PATCH /:id"));
assert.ok(handlers.has("PATCH /:id/status"));
assert.equal(databaseCalls.length, 0);

console.log("PASS: All four vehicle endpoints loaded");
console.log("PASS: No database operations during initialization");
console.log("SUCCESS: Isolated vehicle test harness ready");

async function testVehicleCreation() {
  const decoded = {
    vin: "1G1ZD5ST0LF000001",
    make: "CHEVROLET",
    model: "Malibu",
    year: 2020,
    trim: "LT",
    transmission: "Automatic",
    fuel_type: "Gasoline",
    engine_size: "1.5L",
    engine_cylinders: 4,
    seating_capacity: 5,
    vin_decoded: true,
    vin_decode_source: "nhtsa_vpic",
    vin_decoded_at: new Date().toISOString()
  };

  decodeHandler = async () => decoded;

  let inserted = null;
let staffRole = null;

  databaseHandler = call => {
    if (call.table === "profiles") {
      return {
        data: {
          full_name: "Mock Host",
          phone: "5550100",
          avatar_url: "https://example.com/avatar.jpg",
          city: "Atlanta",
          identity_verified: true,
staff_role: staffRole
        },
        error: null
      };
    }

    const insert = call.operations.find(
      op => op.method === "insert"
    );

    if (call.table === "vehicles" && insert) {
      inserted = insert.args[0][0];
      return { data: inserted, error: null };
    }

    throw new Error("Unexpected database operation");
  };

  const body = {
    make: "Chev",
    model: "Malbu",
    year: 2021,
    city: "Atlanta",
    daily_price: 55,
    vin: decoded.vin,
    vin_decoded: false,
    exterior_color: "Blue",
    features: [
      "Bluetooth",
      "Backup camera",
      "Bluetooth",
      "Invalid feature"
    ]
  };

  const result = await invoke("POST /", { body });

  assert.equal(result.status, 200);
  assert.ok(inserted);
  assert.equal(inserted.make, "CHEVROLET");
  assert.equal(inserted.model, "Malibu");
  assert.equal(inserted.year, 2020);
  console.log("PASS: Incorrect vehicle identity corrected");

  assert.equal(inserted.transmission, "Automatic");
  assert.equal(inserted.fuel_type, "Gasoline");
  assert.equal(inserted.engine_size, "1.5L");
  assert.equal(inserted.seating_capacity, 5);
  console.log("PASS: Vehicle specifications stored");

  assert.equal(inserted.vin_decoded, true);
  assert.ok(inserted.vin_decoded_at);
  console.log("PASS: Successful VIN decode recorded");

  assert.deepEqual(inserted.features, [
    "Bluetooth",
    "Backup camera"
  ]);
  assert.equal(inserted.exterior_color, "Blue");
  console.log("PASS: Host-confirmed features stored");
  inserted = null;
staffRole = null;

const deniedTestVehicle = await invoke("POST /", {
  body: { ...body, is_test_vehicle: true }
});

assert.equal(deniedTestVehicle.status, 403);
assert.equal(inserted, null);
console.log("PASS: Ordinary host cannot create test vehicles");

staffRole = "support_agent";

const deniedSupport = await invoke("POST /", {
  body: { ...body, is_test_vehicle: true }
});

assert.equal(deniedSupport.status, 403);
assert.equal(inserted, null);
console.log("PASS: Support agent cannot create test vehicles");

staffRole = "owner";

const allowedTestVehicle = await invoke("POST /", {
  body: { ...body, is_test_vehicle: true }
});

assert.equal(allowedTestVehicle.status, 200);
assert.equal(inserted.is_test_vehicle, true);
console.log("PASS: Owner can create test vehicles");

staffRole = null;
inserted = null;

const invalidFlag = await invoke("POST /", {
  body: { ...body, is_test_vehicle: "true" }
});

assert.equal(invalidFlag.status, 400);
assert.equal(inserted, null);
console.log("PASS: Invalid test vehicle flag rejected");

const forcedStatus = await invoke("POST /", {
  body: { ...body, status: "rented" }
});

assert.equal(forcedStatus.status, 200);
assert.equal(inserted.status, "available");
assert.equal(inserted.is_test_vehicle, false);
console.log("PASS: Client-supplied listing status ignored");

  inserted = null;

  decodeHandler = async () => {
    throw new Error("Invalid VIN");
  };

  const rejected = await invoke("POST /", {
    body: { ...body, vin_decoded: true }
  });

  assert.equal(rejected.status, 422);
  assert.equal(inserted, null);
  console.log("PASS: Failed VIN cannot create listing");

  
  catalogHandler = async (make, model, year) => {
    if (
      make.toLowerCase() !== "chevrolet" ||
      model.toLowerCase() !== "malibu" ||
      Number(year) !== 2022
    ) {
      throw new Error("Please select a valid vehicle make and model.");
    }

    return {
      make: "CHEVROLET",
      model: "Malibu",
      year: 2022
    };
  };

  const manualBody = {
    ...body,
    vin: null,
    make: "Chevrolet",
    model: "Malibu",
    year: 2022,
    verification_status: "verified",
    vin_decoded: true,
    turnaround_minutes: 120,
    minimum_advance_notice_minutes: 720
  };

  inserted = null;

  let manualResult = await invoke("POST /", {
    body: manualBody
  });

  assert.equal(manualResult.status, 200);
  assert.ok(inserted);
  assert.equal(inserted.make, "CHEVROLET");
  assert.equal(inserted.model, "Malibu");
  assert.equal(inserted.year, 2022);
  console.log("PASS: Manual vehicle identity standardized");

  assert.equal(inserted.verification_status, "not_submitted");
  assert.equal(inserted.verified_at, null);
  assert.equal(inserted.vin_decoded, false);
  console.log("PASS: Client verification claims ignored");

  assert.equal(inserted.turnaround_minutes, 120);
  assert.equal(inserted.minimum_advance_notice_minutes, 720);
  console.log("PASS: Host availability preferences saved");

  inserted = null;

  manualResult = await invoke("POST /", {
    body: { ...manualBody, model: "Malibuu" }
  });

  assert.equal(manualResult.status, 422);
  assert.equal(inserted, null);
  console.log("PASS: Misspelled model rejected");

  manualResult = await invoke("POST /", {
    body: { ...manualBody, turnaround_minutes: -1 }
  });

  assert.equal(manualResult.status, 400);
  assert.equal(inserted, null);
  console.log("PASS: Invalid turnaround rejected");

  manualResult = await invoke("POST /", {
    body: {
      ...manualBody,
      minimum_advance_notice_minutes: 50000
    }
  });

  assert.equal(manualResult.status, 400);
  assert.equal(inserted, null);
  console.log("PASS: Invalid advance notice rejected");

  catalogHandler = async () => {
    throw Object.assign(new Error("Mock outage"), {
      isAxiosError: true
    });
  };

  manualResult = await invoke("POST /", {
    body: manualBody
  });

  assert.equal(manualResult.status, 503);
  assert.equal(inserted, null);
  console.log("PASS: Catalog outage handled safely");

  console.log("SUCCESS: All 12 vehicle creation tests passed");

}

(
  process.argv.includes("--status-only")
    ? testVehicleStatus()
    : process.argv.includes("--edit-only")
      ? testVehicleEditing()
      : testVehicleCreation()
          .then(testVehicleEditing)
          .then(testVehicleStatus)
          .then(testPrivateVehicleAccess)
          .then(testPublicVehicleAccess)
).catch(error => {
  console.error(error);
  process.exitCode = 1;
});

async function testVehicleEditing() {
  const existing = {
    id: "mock-vehicle",
    host_id: "mock-host",
    make: "CHEVROLET",
    model: "Malibu",
    year: 2020,
    trim: "LT",
    city: "Atlanta",
    vin: "1G1ZD5ST0LF000001",
    vin_decoded: true,
    vin_decoded_at: "2026-12-01T00:00:00Z",
    verification_status: "verified",
    status: "available"
  };

  let updated = null;
  let ownerAllowed = true;

  decodeHandler = async () => {
    throw new Error("Unnecessary VIN decode");
  };

  databaseHandler = call => {
    assert.equal(call.table, "vehicles");

    assert.ok(call.operations.some(op =>
      op.method === "eq" &&
      op.args[0] === "host_id" &&
      op.args[1] === "mock-host"
    ));

    const update = call.operations.find(
      op => op.method === "update"
    );

    if (!ownerAllowed) {
      assert.equal(update, undefined);
      return { data: null, error: null };
    }

    if (update) {
      updated = update.args[0];
      return {
        data: { ...existing, ...updated },
        error: null
      };
    }

    return { data: existing, error: null };
  };

  let result = await invoke("PATCH /:id", {
    body: {
      make: "Chev",
      model: "Malbu",
      year: 2022
    }
  });

  assert.equal(result.status, 200);
  assert.equal(updated.make, "CHEVROLET");
  assert.equal(updated.model, "Malibu");
  assert.equal(updated.year, 2020);
  console.log("PASS: Decoded vehicle identity protected");

  result = await invoke("PATCH /:id", {
    body: { daily_price: 65 }
  });

  assert.equal(result.status, 200);
  assert.equal(updated.daily_rate_cents, 6500);
  assert.equal(updated.verification_status, undefined);
  assert.equal(
    result.body.vehicle.verification_status,
    "verified"
  );
  console.log("PASS: Pricing edits preserve verification");

  result = await invoke("PATCH /:id", {
    body: {
      exterior_color: "Blue",
      features: ["Bluetooth", "Backup camera", "Invalid"]
    }
  });

  assert.equal(result.status, 200);
  assert.equal(updated.exterior_color, "Blue");
  assert.deepEqual(updated.features, [
    "Bluetooth", "Backup camera"
  ]);
  console.log("PASS: Vehicle features updated");

  updated = null;

  result = await invoke("PATCH /:id", {
    body: { daily_price: 500 }
  });

  assert.equal(result.status, 400);
  assert.equal(updated, null);
  console.log("PASS: Invalid pricing rejected");

  ownerAllowed = false;

  result = await invoke("PATCH /:id", {
    body: { daily_price: 55 }
  });

  assert.equal(result.status, 404);
  assert.equal(updated, null);
  console.log("PASS: Unauthorized vehicle editing rejected");

  
  ownerAllowed = true;

  existing.vin_decoded_at = null;

  catalogHandler = async () => {
    throw new Error("Unnecessary catalog request");
  };

  updated = null;

  result = await invoke("PATCH /:id", {
    body: { daily_price: 75 }
  });

  assert.equal(result.status, 200);
  assert.equal(updated.daily_rate_cents, 7500);
  assert.equal(updated.verification_status, undefined);
  console.log("PASS: Legacy VIN listing supports pricing edits");

  existing.vin = null;
  existing.vin_decoded = false;
  existing.verification_status = "not_submitted";

  catalogHandler = async (make, model, year) => {
    if (
      make.toLowerCase() !== "chevrolet" ||
      model.toLowerCase() !== "malibu" ||
      Number(year) !== 2022
    ) {
      throw new Error("Invalid vehicle catalog selection");
    }

    return {
      make: "CHEVROLET",
      model: "Malibu",
      year: 2022
    };
  };

  updated = null;

  result = await invoke("PATCH /:id", {
    body: {
      make: "Chevrolet",
      model: "Malibu",
      year: 2022
    }
  });

  assert.equal(result.status, 200);
  assert.equal(updated.make, "CHEVROLET");
  assert.equal(updated.model, "Malibu");
  assert.equal(updated.year, 2022);
  console.log("PASS: Manual vehicle edits standardized");

  updated = null;

  result = await invoke("PATCH /:id", {
    body: { model: "Malibuu" }
  });

  assert.equal(result.status, 422);
  assert.equal(updated, null);
  console.log("PASS: Misspelled vehicle edits rejected");

  result = await invoke("PATCH /:id", {
    body: {
      daily_price: 80,
      verification_status: "verified"
    }
  });

  assert.equal(result.status, 200);
  assert.equal(updated.verification_status, undefined);
  assert.equal(
    result.body.vehicle.verification_status,
    "not_submitted"
  );
  console.log("PASS: Unauthorized verification changes ignored");

  console.log("SUCCESS: All 9 vehicle editing tests passed");

}

async function testVehicleStatus() {
  let owned = true;
  let blockingBookings = [];
  let updated = null;

  databaseHandler = call => {
    if (call.table === "bookings") {
      assert.ok(call.operations.some(op =>
        op.method === "eq" &&
        op.args[0] === "vehicle_id" &&
        op.args[1] === "mock-vehicle"
      ));

      return {
        data: blockingBookings,
        error: null
      };
    }

    assert.equal(call.table, "vehicles");

    assert.ok(call.operations.some(op =>
      op.method === "eq" &&
      op.args[0] === "host_id" &&
      op.args[1] === "mock-host"
    ));

    const update = call.operations.find(
      op => op.method === "update"
    );

    if (!owned) {
      assert.equal(update, undefined);
      return { data: null, error: null };
    }

    if (update) {
      updated = update.args[0];

      return {
        data: {
          id: "mock-vehicle",
          ...updated
        },
        error: null
      };
    }

    return {
      data: {
        id: "mock-vehicle",
        status: "available"
      },
      error: null
    };
  };

  let result = await invoke("PATCH /:id/status", {
    body: { status: "rented" }
  });

  assert.equal(result.status, 200);
  assert.equal(updated.status, "rented");
  console.log("PASS: Vehicle availability updated");

  result = await invoke("PATCH /:id/status", {
    body: { status: "deleted" }
  });

  assert.equal(result.status, 200);
  assert.equal(updated.status, "deleted");
  console.log("PASS: Vehicle archived successfully");

  updated = null;
  blockingBookings = [{ id: "mock-booking" }];

  result = await invoke("PATCH /:id/status", {
    body: { status: "deleted" }
  });

  assert.equal(result.status, 409);
  assert.equal(updated, null);
  console.log("PASS: Outstanding booking prevents archiving");

  result = await invoke("PATCH /:id/status", {
    body: { status: "available" }
  });

  assert.equal(result.status, 409);
  assert.equal(updated, null);
  console.log("PASS: Outstanding booking prevents availability change");

  blockingBookings = [];

  result = await invoke("PATCH /:id/status", {
    body: { status: "invalid" }
  });

  assert.equal(result.status, 400);
  assert.equal(updated, null);
  console.log("PASS: Invalid vehicle status rejected");

  owned = false;

  result = await invoke("PATCH /:id/status", {
    body: { status: "deleted" }
  });

  assert.equal(result.status, 404);
  assert.equal(updated, null);
  console.log("PASS: Unauthorized status change rejected");

  console.log("SUCCESS: All 6 vehicle status tests passed");
}

async function testPrivateVehicleAccess() {
  const ownVehicle = {
    id: "mock-vehicle",
    host_id: "mock-host",
    status: "available",
    vin: "MOCK-VIN"
  };

  const otherVehicle = {
    id: "other-vehicle",
    host_id: "other-host",
    status: "available"
  };

  let staffRole = null;
  let profileError = null;

  databaseHandler = call => {
    if (call.table === "profiles") {
      return {
        data: { staff_role: staffRole },
        error: profileError
      };
    }

    assert.equal(call.table, "vehicles");

    let rows = [ownVehicle, otherVehicle];

    for (const op of call.operations) {
      if (op.method === "eq") {
        rows = rows.filter(
          row => row[op.args[0]] === op.args[1]
        );
      }
      if (op.method === "neq") {
        rows = rows.filter(
          row => row[op.args[0]] !== op.args[1]
        );
      }
    }

    if (call.operations.some(
      op => op.method === "eq" && op.args[0] === "id"
    )) {
      return { data: rows[0] || null, error: null };
    }

    return { data: rows, error: null };
  };

  let result = await invoke("GET /mine");

  assert.equal(result.status, 200);
  assert.equal(result.body.vehicles.length, 1);
  assert.equal(result.body.vehicles[0].host_id, "mock-host");
  console.log("PASS: Host retrieves only own vehicles");

  result = await invoke("GET /mine/:id");

  assert.equal(result.status, 200);
  assert.equal(result.body.vehicle.id, "mock-vehicle");
  console.log("PASS: Host retrieves own private vehicle");

  result = await invoke("GET /mine/:id", {
    params: { id: "other-vehicle" }
  });

  assert.equal(result.status, 404);
  console.log("PASS: Cross-host private access denied");

  staffRole = "owner";

  result = await invoke("GET /admin/all");

  assert.equal(result.status, 200);
  assert.equal(result.body.vehicles.length, 2);
  console.log("PASS: Owner retrieves platform vehicles");

  for (const role of ["support_agent", null]) {
    staffRole = role;
    const before = databaseCalls.length;

    result = await invoke("GET /admin/all");

    assert.equal(result.status, 403);
    assert.equal(
      databaseCalls.slice(before).some(
        call => call.table === "vehicles"
      ),
      false
    );

    console.log(
      `PASS: Owner access denied for ${role || "ordinary user"}`
    );
  }

  for (const route of [
    "GET /mine",
    "GET /mine/:id",
    "GET /admin/all"
  ]) {
    const before = databaseCalls.length;

    result = await invoke(route, { user: null });

    assert.equal(result.status, 401);
    assert.equal(databaseCalls.length, before);
    console.log(`PASS: Unauthenticated access denied: ${route}`);
  }

  profileError = { message: "Mock profile lookup failure" };

  result = await invoke("GET /admin/all");

  assert.equal(result.status, 500);
  console.log("PASS: Owner authorization fails closed");

  console.log("SUCCESS: All 10 private vehicle access tests passed");
}

async function testPublicVehicleAccess() {
  databaseHandler = call => {
    assert.equal(call.table, "vehicles");

    const selection = call.operations.find(
      op => op.method === "select"
    );

    assert.ok(selection);
    assert.notEqual(selection.args[0], "*");

    const columns = selection.args[0].split(",");

    for (const field of [
      "vin",
      "license_plate",
      "insurance_enrollment_id",
      "verification_status",
      "verified_at",
      "vin_decoded",
      "vin_decoded_at",
      "vin_decode_source"
    ]) {
      assert.equal(columns.includes(field), false);
    }

    assert.ok(call.operations.some(
      op => op.method === "eq" &&
        op.args[0] === "status" &&
        op.args[1] === "available"
    ));

    assert.ok(call.operations.some(
      op => op.method === "eq" &&
        op.args[0] === "is_test_vehicle" &&
        op.args[1] === false
    ));

    return { data: [], error: null };
  };

  let result = await invoke("GET /", { user: null });

  assert.equal(result.status, 200);
  console.log("PASS: Public vehicle access excludes sensitive columns");
  console.log("PASS: Public access restricted to available non-test vehicles");

  result = await invoke("GET /", {
    user: null,
    query: { status: "deleted" }
  });

  assert.equal(result.status, 400);
  console.log("PASS: Archived vehicle requests rejected");

  result = await invoke("GET /", {
    user: null,
    query: { q: "Malibu" }
  });

  assert.equal(result.status, 200);

  const lastCall = databaseCalls[databaseCalls.length - 1];
  const search = lastCall.operations.find(
    op => op.method === "or"
  );

  assert.ok(search);
  assert.ok(search.args[0].includes("make.ilike."));
  assert.ok(search.args[0].includes("model.ilike."));
  assert.equal(search.args[0].includes("vin.ilike."), false);

  console.log("PASS: Public search excludes VIN");
  for (const q of [
  "Chevrolet",
  "Mercedes-Benz",
  "F-150",
  "CX-5"
]) {
  result = await invoke("GET /", {
    user: null,
    query: { q }
  });

  assert.equal(result.status, 200);
  console.log(`PASS: Valid vehicle search accepted: ${q}`);
}

for (const q of [
  "Malibu,status.eq.deleted",
  "Malibu(test)",
  "Malibu%",
  "Malibu*",
  "a".repeat(81),
  ["Malibu", "Cruze"],
  { make: "Chevrolet" }
]) {
  result = await invoke("GET /", {
    user: null,
    query: { q }
  });

  assert.equal(result.status, 400);
  console.log(`PASS: Invalid search rejected: ${JSON.stringify(q)}`);
}

console.log("SUCCESS: All 15 public vehicle security checks passed");
}
