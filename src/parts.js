// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 UncleJS
//
// Every part you can point at: its name, what it does, and a detail line.
// g = layer it belongs to (see LAYERS).

export const LAYERS = [
  ['castings', 'Block, heads and pans'],
  ['cover', 'Timing cover'],
  ['bottom', 'Crank, rods and pistons'],
  ['valves', 'Camshafts and valves'],
  ['timing', 'Timing chains and VVT-i'],
  ['intake', 'Intake'],
  ['exhaust', 'Exhaust'],
  ['fuel', 'Fuel system'],
  ['ignition', 'Ignition and sensors'],
  ['lube', 'Oil system'],
  ['cooling', 'Cooling system'],
  ['belt', 'Belt and accessories'],
  ['fan', 'Cooling fan'],
];
export const FLUIDS = [
  ['oil', 'Oil'], ['fuel', 'Fuel'], ['air', 'Intake air'], ['burnt', 'Exhaust gas'], ['coolant', 'Coolant'],
];

export const PARTS = {
  // castings
  block: { g: 'castings', n: 'Cylinder block', f: 'The aluminium casting everything bolts to. Holds the six cylinders in a 60° V, carries the crankshaft, and contains the oil galleries and water jackets.' },
  liner: { g: 'castings', n: 'Cylinder liner', f: 'Cast-iron sleeve the piston rings slide on. Iron resists wear that bare aluminium could not.', d: 'Bore 94.000–94.012 mm. The outside is cast rough so the aluminium grips it.' },
  head: { g: 'castings', n: 'Cylinder head', f: 'Closes the top of the cylinders. Contains the combustion chambers, the intake and exhaust ports, valves, camshafts and coolant passages.', d: 'Four valves per cylinder in a pent-roof chamber.' },
  headCover: { g: 'castings', n: 'Cylinder head cover', f: 'Seals the top of the head, keeping oil in and dirt out. The ignition coils sit in its wells.' },
  mainCap: { g: 'castings', n: 'Main bearing cap', f: 'Bolts under the crankshaft and clamps it into the block against the firing loads.' },
  pan1: { g: 'castings', n: 'Oil pan (No. 1)', f: 'Upper aluminium pan. Closes the crankcase and stiffens the bottom of the engine.' },
  pan2: { g: 'castings', n: 'Oil pan (No. 2)', f: 'Steel sump at the lowest point. Stores the oil and gives it time to cool and lose air bubbles.', d: 'Refill with a new filter: 5.2 litres.' },
  gasket: { g: 'castings', n: 'Cylinder head gasket', f: 'Seals combustion pressure, oil and coolant from one another between block and head.', d: 'Made of laminated steel.' },
  cover: { g: 'cover', n: 'Timing chain cover', f: 'Encloses the timing chains. The oil pump and water pump are built into it.', d: 'Held by 24 bolts and 2 nuts.' },

  // bottom end
  crank: { g: 'bottom', n: 'Crankshaft', f: 'Turns the pistons’ up-and-down motion into rotation. Each piston pushes on an offset crank pin, like a foot on a pedal.', d: 'Main journals 72 mm, crank pins 56 mm. Pins are split by 60° so the V6 fires evenly every 120°.' },
  counterweight: { g: 'bottom', n: 'Crank web and counterweight', f: 'Joins the journals to the pins. The heavy side balances the piston and rod opposite it.', d: 'Nine counterweights.' },
  mainBearing: { g: 'bottom', n: 'Main bearing', f: 'Thin soft-metal shell. The crankshaft floats inside it on a film of pressurised oil and never touches metal.', d: 'Four main bearings.' },
  rodBearing: { g: 'bottom', n: 'Connecting rod bearing', f: 'Carries the firing load from the rod to the crank pin on an oil film.', d: 'Oil clearance 0.026–0.046 mm.' },
  rod: { g: 'bottom', n: 'Connecting rod', f: 'Links the piston to the crankshaft and carries the combustion force down to it.', d: '160 mm between centres.' },
  rodCap: { g: 'bottom', n: 'Rod cap and bolts', f: 'The removable half of the big end, so the rod can be clamped around the crank pin.' },
  piston: { g: 'bottom', n: 'Piston', f: 'Moves up and down 95 mm. It draws in the charge, squeezes it, takes the push of combustion, then sweeps out the exhaust.', d: 'Diameter 93.91–93.94 mm. Two strokes down and two up for each firing.' },
  pistonPin: { g: 'bottom', n: 'Piston pin', f: 'The hinge between piston and connecting rod.', d: 'Diameter 22 mm.' },
  ring1: { g: 'bottom', n: 'No. 1 compression ring', f: 'Top ring. Holds combustion pressure above the piston and passes piston heat to the liner.', d: 'End gap 0.30–0.40 mm.' },
  ring2: { g: 'bottom', n: 'No. 2 compression ring', f: 'Catches gas that passes the top ring and scrapes oil down.' },
  ring3: { g: 'bottom', n: 'Oil control ring', f: 'Wipes surplus oil off the liner and returns it to the sump through holes in the piston.' },
  flexplate: { g: 'bottom', n: 'Drive plate and ring gear', f: 'Passes the engine’s output to the transmission. The starter motor turns its outer teeth to start the engine.' },
  pulley: { g: 'belt', n: 'Crankshaft pulley and damper', f: 'Drives the accessory belt. A rubber layer inside absorbs the twisting vibration of the crankshaft.' },
  crankRotor: { g: 'ignition', n: 'Crank angle sensor rotor', f: 'Toothed wheel on the crankshaft. The missing teeth tell the ECU exactly where the crank is.' },
  crankSensor: { g: 'ignition', n: 'Crankshaft position sensor', f: 'Reads the rotor teeth. The ECU uses this signal to time every spark and injection.' },

  // valvetrain
  camIn: { g: 'valves', n: 'Intake camshaft', f: 'Pushes the intake valves open. Turns once for every two turns of the crankshaft. VVT-i can shift its timing.', d: 'Lobe height 44.17–44.27 mm.' },
  camEx: { g: 'valves', n: 'Exhaust camshaft', f: 'Pushes the exhaust valves open. Driven from the intake side by a short chain, with fixed timing.', d: 'Lobe height 44.58–44.68 mm.' },
  camCap: { g: 'valves', n: 'Camshaft bearing cap', f: 'Holds the camshaft down in its bearing and seals in its oil supply.' },
  valveIn: { g: 'valves', n: 'Intake valve', f: 'Opens to let air and fuel into the cylinder, then seals it for compression and combustion.', d: 'Two per cylinder. Length 106.95 mm, stem 5.5 mm, face angle 45.5°.' },
  valveEx: { g: 'valves', n: 'Exhaust valve', f: 'Opens near the end of the power stroke to let burnt gas out. The hottest moving part in the engine.', d: 'Two per cylinder. Length 105.80 mm.' },
  lifter: { g: 'valves', n: 'Valve lifter (bucket)', f: 'Sits between the cam lobe and the valve stem and takes the sideways rubbing of the lobe. Its thickness sets the valve clearance.', d: 'Shimless, 31 mm. Cold clearance: intake 0.15–0.25 mm, exhaust 0.29–0.39 mm.' },
  valveSpring: { g: 'valves', n: 'Valve spring', f: 'Pulls the valve shut and keeps the lifter pressed against the cam lobe.', d: 'Installed height 33.3 mm at 186–206 N.' },
  retainer: { g: 'valves', n: 'Spring retainer', f: 'Locks the spring to the valve stem with two small tapered keepers.' },
  valveGuide: { g: 'valves', n: 'Valve guide', f: 'Keeps the valve stem straight so the valve lands squarely on its seat.' },
  valveSeat: { g: 'valves', n: 'Valve seat', f: 'Hardened ring in the head. The valve seals against it and sheds its heat through it.' },

  // timing drive
  chain1: { g: 'timing', n: 'No. 1 timing chain', f: 'Runs from the crankshaft over both intake cam gears, keeping valves and pistons in step.', d: 'Roller chain, 9.525 mm pitch. The crank gear has 18 teeth and the cam gears 36, so the cams turn at half speed.' },
  chain2: { g: 'timing', n: 'No. 2 timing chain', f: 'Short chain that drives the exhaust camshaft from the intake cam gear. One per bank.' },
  crankGear: { g: 'timing', n: 'Crankshaft timing gear', f: 'Drives the timing chain. Its flats also drive the oil pump.', d: '18 teeth.' },
  idler: { g: 'timing', n: 'Idle sprocket', f: 'Guides the chain down through the V between the banks. It turns the opposite way to every other sprocket.', d: '18 teeth.' },
  vvt: { g: 'timing', n: 'VVT-i controller', f: 'Oil-powered coupling between the cam gear and the intake camshaft. Oil pressure on either side of its vanes turns the cam to open the intake valves earlier or later.', d: 'Range 50° of crankshaft angle, intake side only on this version.' },
  camGearEx: { g: 'timing', n: 'Exhaust cam sprocket', f: 'Turns the exhaust camshaft at the same speed as the intake camshaft.', d: '22 teeth.' },
  tensioner1: { g: 'timing', n: 'No. 1 chain tensioner', f: 'Uses a spring, oil pressure and a ratchet to push the slipper against the chain and take up slack.' },
  slipper: { g: 'timing', n: 'Chain tensioner slipper', f: 'Curved arm that presses on the slack side of the chain.' },
  damper1: { g: 'timing', n: 'No. 1 chain vibration damper', f: 'Fixed guide that stops the tight side of the chain whipping.' },
  damper2: { g: 'timing', n: 'No. 2 chain vibration damper', f: 'Guides the chain on each side of the idle sprocket.' },
  tensioner2: { g: 'timing', n: 'No. 2 / No. 3 chain tensioner', f: 'Shoe pushed by a spring and oil pressure to keep the short exhaust-cam chain tight. One per bank.' },
  ocv: { g: 'timing', n: 'Camshaft timing oil control valve', f: 'Solenoid valve. The ECU uses it to send oil to the advance or retard side of the VVT-i controller.' },
  camSensor: { g: 'ignition', n: 'VVT sensor (cam position)', f: 'Tells the ECU where the intake camshaft is, and which cylinder is on its compression stroke.' },

  // intake / exhaust
  throttle: { g: 'intake', n: 'Throttle body', f: 'Controls how much air enters the engine, and so how much power it makes. Opened by an electric motor (ETCS-i), not a cable.' },
  throttlePlate: { g: 'intake', n: 'Throttle valve', f: 'The plate that turns to let air through. Move the throttle control to see it open.', d: 'Diameter 65 mm.' },
  hose: { g: 'intake', n: 'Air intake hose', f: 'Brings filtered air from the air cleaner. A mass air flow meter upstream measures it.' },
  plenum: { g: 'intake', n: 'Intake air surge tank', f: 'Air reservoir that evens out the pulses of the six cylinders so each gets the same supply.', d: 'Made of plastic.' },
  acis: { g: 'intake', n: 'ACIS valve', f: 'Flap in the wall dividing the surge tank. Closed, it makes the intake act longer for mid-range torque. Open, it acts shorter for high-speed power.', d: 'Closes between 2,200 and 4,100 rpm when the throttle is open 60° or more. Otherwise it stays open.' },
  runner: { g: 'intake', n: 'Intake manifold runner', f: 'Carries air from the surge tank to one cylinder’s intake port.' },
  exManifold: { g: 'exhaust', n: 'Exhaust manifold', f: 'Collects hot exhaust gas from the three cylinders of one bank and leads it to the exhaust pipe.' },
  afSensor: { g: 'exhaust', n: 'Air-fuel ratio sensor', f: 'Measures the oxygen left in the exhaust. The ECU uses it to correct the amount of fuel injected.' },

  // fuel
  rail: { g: 'fuel', n: 'Fuel delivery pipe (rail)', f: 'Feeds pressurised petrol to the three injectors of one bank.' },
  injector: { g: 'fuel', n: 'Fuel injector', f: 'Electric valve that sprays a fine mist of petrol at the back of the intake valves, once per cycle, timed by the ECU.', d: 'Twelve spray holes for a fine mist.' },
  regulator: { g: 'fuel', n: 'Fuel pressure regulator', f: 'Keeps fuel pressure steady compared with the intake manifold and sends the surplus back to the tank.', d: '281–287 kPa on this version.' },
  pulsation: { g: 'fuel', n: 'Fuel pulsation damper', f: 'Diaphragm that absorbs the pressure pulses made as the injectors open and close.' },
  fuelPipe: { g: 'fuel', n: 'Fuel pipe', f: 'Carries petrol from the tank to the rails, across to the other bank, and back.' },

  // ignition
  plug: { g: 'ignition', n: 'Spark plug', f: 'Makes the spark that ignites the compressed air and fuel.', d: 'Gap 1.0–1.1 mm. Denso K20HR-U11 or NGK LFR6C11 on this version.' },
  coil: { g: 'ignition', n: 'Ignition coil with igniter', f: 'Raises battery voltage to tens of thousands of volts to jump the spark plug gap. Each cylinder has its own coil.' },
  knock: { g: 'ignition', n: 'Knock sensor', f: 'Listens for knocking combustion. The ECU delays the spark when it hears it.' },

  // lube
  strainer: { g: 'lube', n: 'Oil strainer and pickup', f: 'Draws oil from the bottom of the sump and keeps out large debris.' },
  pumpInner: { g: 'lube', n: 'Oil pump drive rotor', f: 'Turned directly by the crankshaft. As its lobes leave the outer rotor they draw oil in; as they mesh again they squeeze it out.' },
  pumpOuter: { g: 'lube', n: 'Oil pump driven rotor', f: 'Carried round by the drive rotor on a slightly offset centre. The changing gap between the two moves the oil.' },
  pumpBody: { g: 'lube', n: 'Oil pump body', f: 'Part of the timing chain cover. Holds the pump rotors and the relief valve that limits oil pressure.', d: 'Pressure: at least 29 kPa at idle, 294–588 kPa at 3,000 rpm.' },
  filter: { g: 'lube', n: 'Oil filter', f: 'All oil from the pump passes through its paper element before reaching the bearings.' },
  filterBracket: { g: 'lube', n: 'Oil filter bracket', f: 'Mounts the filter upright at the top front of the engine and joins it to the oil passages. The oil pressure switch screws into it.' },
  gallery: { g: 'lube', n: 'Main oil gallery', f: 'The main oil passage along the block. Feeds the crankshaft bearings, piston jets, heads and chains.' },
  oilWay: { g: 'lube', n: 'Oil passage', f: 'Drilled or cast channel that carries oil under pressure to where it is needed.' },
  crankOil: { g: 'lube', n: 'Crankshaft oil drilling', f: 'Passage inside the crankshaft that carries oil from a main bearing to the rod bearing.' },
  oilJet: { g: 'lube', n: 'Piston oil nozzle', f: 'Sprays oil at the underside of the pistons to cool them and to lubricate the pins and liners.', d: 'Three, bolted in between the banks. Each has two pipes, one per piston.' },
  sumpOil: { g: 'lube', n: 'Engine oil', f: 'Lubricates, cools, cleans and seals. It also works the chain tensioner and the VVT-i controllers.' },
  dipstick: { g: 'lube', n: 'Oil level gauge (dipstick)', f: 'Shows how much oil is in the sump.' },

  // cooling
  waterPump: { g: 'cooling', n: 'Water pump', f: 'Belt-driven impeller bolted to the front of the timing chain cover. Pushes coolant through the block and heads.' },
  waterInlet: { g: 'cooling', n: 'Water inlet and thermostat', f: 'Coolant returns from the radiator here. The thermostat stays closed until the engine is warm.', d: 'Starts to open at 80–84 °C.' },
  waterOutlet: { g: 'cooling', n: 'Water outlet', f: 'Hot coolant leaves both heads here on its way to the radiator.' },
  jacket: { g: 'cooling', n: 'Water jacket', f: 'Space around the cylinders where coolant picks up heat.' },
  fan: { g: 'fan', n: 'Cooling fan and fluid coupling', f: 'Pulls air through the radiator. The coupling only drives the fan hard when the air reaching it is hot.' },

  // belt
  belt: { g: 'belt', n: 'V-ribbed belt', f: 'One belt drives all the accessories from the crankshaft pulley. It passes the water pump twice.' },
  alternator: { g: 'belt', n: 'Alternator', f: 'Generates electricity for the vehicle and charges the battery.' },
  steering: { g: 'belt', n: 'Power steering vane pump', f: 'Supplies oil pressure for the power steering.' },
  aircon: { g: 'belt', n: 'Air-conditioning compressor', f: 'Compresses refrigerant for the air conditioner.' },
  idlerBelt: { g: 'belt', n: 'Belt idler pulley', f: 'Free-turning pulley that steers the belt so it wraps far enough round the pulleys it drives.' },
  tensionerBelt: { g: 'belt', n: 'Belt tensioner', f: 'Spring-loaded pulley that keeps the belt tight.' },

  // working fluids inside the cylinder
  chamber: { g: null, n: 'Combustion chamber', f: 'The space above the piston. Watch the charge flow in, get squeezed, burn outward from the spark plug, and leave as exhaust.' },
};
