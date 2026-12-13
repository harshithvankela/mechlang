import { moleculeRegistry } from './molecules.js';

const STEP_Y_GAP = 240;
const STEP_X_GAP = 260;
const MOLECULE_X_GAP = 180;
const MOLECULE_Y_GAP = 100;
const STEP_Y_ORIGIN = 140;
const STEP_X_ORIGIN = 120;
const PADDING = 80;


function resolveMol(alias, step) {
  if (!Object.hasOwn(step.species, alias)) return null;
  const molKey = step.species[alias];
  return Object.hasOwn(moleculeRegistry, molKey) ? moleculeRegistry[molKey] : null;
}

function escapeText(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function parseArrowRef(ref) {
  const dotIndex = ref.indexOf('.');

  if (dotIndex === -1) {
    return {
      alias: ref,
      atomLabel: null,
      atomB: null
    };
  }

  const alias = ref.slice(0, dotIndex);
  const atomPart = ref.slice(dotIndex + 1);
  const dashIdx = atomPart.indexOf('-');

  if (dashIdx === -1) {
    return {
      alias,
      atomLabel: atomPart,
      atomB: null
    };
  }

  return {
    alias,
    atomLabel: atomPart.slice(0, dashIdx),
    atomB: atomPart.slice(dashIdx + 1)
  };
}

function getAtomPos(
  mol,
  ref,
  role='to'
){

  if(!mol){

    return{
      x:0,
      y:0
    };
  }

  // Bond reference

  if(

    ref.atomB &&
    Object.hasOwn(mol.atoms, ref.atomLabel) &&
    Object.hasOwn(mol.atoms, ref.atomB)

  ){

    const a=
      mol.atoms[
        ref.atomLabel
      ];

    const b=
      mol.atoms[
        ref.atomB
      ];

    const midpoint={

      x:
        (a.x+b.x)/2,

      y:
        (a.y+b.y)/2
    };

    // leaving-group arrow originates
    // from bond midpoint

    if(
      role==='from'
    ){
      return midpoint;
    }

    // attack arrow also targets
    // bond midpoint

    return midpoint;
  }

  if(

    ref.atomLabel &&
    Object.hasOwn(mol.atoms, ref.atomLabel)

  ){

    return mol.atoms[
      ref.atomLabel
    ];
  }

  return(
    Object.values(
      mol.atoms
    )[0]
    ??
    {
      x:0,
      y:0
    }
  );
}

function buildLaneMap(ast) {
  const map = new Map();
  let i = 0;

  for (const step of ast.steps) {
    for (const mol of Object.values(step.species)) {
      if (!map.has(mol)) {
        map.set(mol, i++);
      }
    }
  }

  return map;
}

function getOrderedAliases(
  entities,
  laneMap
) {

  return entities
    .slice()
    .sort((a, b) => {

      const laneA =
        laneMap.get(a.molecule) ?? 0;

      const laneB =
        laneMap.get(b.molecule) ?? 0;

      return laneA - laneB;
    })
    .map(entity => entity.alias);
}


function buildRenderEntities(step) {

  const entities = [];

  for (
    const [alias, molecule]
    of Object.entries(step.species)
  ) {

    const inferred = step.originalSpecies == null
      ? alias.startsWith('inferred_')
      : !Object.hasOwn(step.originalSpecies, alias);

    entities.push({
      alias,
      molecule,

      role:
        inferred
          ? 'product'
          : 'reactant'
    });
  }

  return entities;
}

function computePositions(
  steps,
  horizontal,
  laneMap
) {

  return steps.map((step, si) => {

    const entities =
      buildRenderEntities(step);

    const reactants =
      entities.filter(
        e => e.role === 'reactant'
      );

    const products =
      entities.filter(
        e => e.role === 'product'
      );

    const orderedReactants =
      getOrderedAliases(
        reactants,
        laneMap
      );

    const orderedProducts =
      getOrderedAliases(
        products,
        laneMap
      );

    const stepPos = Object.create(null);

    const reactionCenterX =
      STEP_X_ORIGIN +
      si * STEP_X_GAP;

    const reactionCenterY =
      STEP_Y_ORIGIN +
      si * STEP_Y_GAP;

    // ─────────────────────────────────────
    // Reactants
    // ─────────────────────────────────────

    orderedReactants.forEach(
      (alias, i) => {

        if (horizontal) {

          stepPos[alias] = {

            x:
              reactionCenterX,

            y:
              STEP_Y_ORIGIN +
              i * MOLECULE_Y_GAP
          };

        } else {

          stepPos[alias] = {

            x:
              reactionCenterX +
              i * MOLECULE_X_GAP,

            y:
              reactionCenterY
          };
        }
      }
    );

    // ─────────────────────────────────────
    // Products
    // ─────────────────────────────────────

    orderedProducts.forEach(
      (alias, i) => {

        if (horizontal) {

          stepPos[alias] = {

            x:
              reactionCenterX,

            y:
              STEP_Y_ORIGIN +
              (reactants.length + 3 + i)
              * MOLECULE_Y_GAP
          };

        } else {

          stepPos[alias] = {

            // Keep products clearly separated
            // from reaction center

            x:
              reactionCenterX +
              450,

            // Stack vertically

            y:
              reactionCenterY +
              120 +
              i * MOLECULE_Y_GAP
          };
        }
      }
    );

    return stepPos;

  });
}
    
function computeCanvas(positions) {

  let maxX = 0;
  let maxY = 0;

  for (const stepPos of positions) {

    for (const { x, y } of Object.values(stepPos)) {

      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  return {
    width: maxX + PADDING * 2,
    height: maxY + PADDING * 2
  };
}

function renderMolecule(alias, step, ox, oy, labelBoxes) {

  const mol = resolveMol(alias, step);

  if (!mol) {

    return `
      <text
        x="${ox}"
        y="${oy}"
        font-family="sans-serif"
        font-size="13"
        fill="red"
      >
        [${escapeText(alias)}?]
      </text>
    `;
  }

  let svg = '';

  for (const bond of (mol.bonds || [])) {

    const [aKey, bKey, order = 1] = bond;

    if (!Object.hasOwn(mol.atoms, aKey) || !Object.hasOwn(mol.atoms, bKey)) continue;
    const a1 = mol.atoms[aKey];
    const a2 = mol.atoms[bKey];

    const x1 = ox + a1.x;
    const y1 = oy + a1.y;
    const x2 = ox + a2.x;
    const y2 = oy + a2.y;

    if (order === 2) {

      const dx = x2 - x1;
      const dy = y2 - y1;

      const len =
        Math.sqrt(dx * dx + dy * dy) || 1;

      const nx = (-dy / len) * 3;
      const ny = (dx / len) * 3;

      svg += `
        <line
          x1="${x1 + nx}"
          y1="${y1 + ny}"
          x2="${x2 + nx}"
          y2="${y2 + ny}"
          stroke="black"
          stroke-width="1.5"
        />
      `;

      svg += `
        <line
          x1="${x1 - nx}"
          y1="${y1 - ny}"
          x2="${x2 - nx}"
          y2="${y2 - ny}"
          stroke="black"
          stroke-width="1.5"
        />
      `;

    } else {

      svg += `
        <line
          x1="${x1}"
          y1="${y1}"
          x2="${x2}"
          y2="${y2}"
          stroke="black"
          stroke-width="1.5"
        />
      `;
    }
  }

  for (const [key, pos] of Object.entries(mol.atoms)) {

    const label =
      mol.labels && Object.hasOwn(mol.labels, key) ? mol.labels[key] : key;

    const lx = ox + pos.x;
    const ly = oy + pos.y;

    const w =
      label.length > 1
        ? label.length * 9
        : 14;

    const box = {
      x: lx - w / 2,
      y: ly - 9,
      width: w,
      height: 18
    };

    labelBoxes.push(box);

    svg += `
      <rect
        x="${box.x}"
        y="${box.y}"
        width="${box.width}"
        height="${box.height}"
        fill="white"
      />
    `;

    svg += `
      <text
        x="${lx}"
        y="${ly}"
        font-family="sans-serif"
        font-size="14"
        text-anchor="middle"
        dominant-baseline="middle"
      >
        ${escapeText(label)}
      </text>
    `;
  }

  if (mol.charge && mol.charge !== 0) {

    const firstPos =
      Object.values(mol.atoms)[0];

    const chargeLabel =
      mol.charge === 1
        ? '+'
        : mol.charge === -1
          ? '−'
          : mol.charge > 0
            ? `${mol.charge}+`
            : `${Math.abs(mol.charge)}−`;

    svg += `
      <text
        x="${ox + firstPos.x + 10}"
        y="${oy + firstPos.y - 12}"
        font-family="sans-serif"
        font-size="11"
      >
        ${chargeLabel}
      </text>
    `;
  }

  return svg;
}

function sampleQuadratic(
  x1,
  y1,
  cx,
  cy,
  x2,
  y2,
  t
) {

  return {

    x:
      (1 - t) ** 2 * x1 +
      2 * (1 - t) * t * cx +
      t ** 2 * x2,

    y:
      (1 - t) ** 2 * y1 +
      2 * (1 - t) * t * cy +
      t ** 2 * y2
  };
}

function collides(
  x1,
  y1,
  cx,
  cy,
  x2,
  y2,
  labelBoxes
) {

  for (
    let t = 0.08;
    t <= 0.92;
    t += 0.05
  ) {

    const p = sampleQuadratic(
      x1,
      y1,
      cx,
      cy,
      x2,
      y2,
      t
    );

    for (const b of labelBoxes) {

      if (
        p.x >= b.x &&
        p.x <= b.x + b.width &&
        p.y >= b.y &&
        p.y <= b.y + b.height
      ) {
        return true;
      }
    }
  }

  return false;
}

function offsetEndpoint(
  x1,
  y1,
  x2,
  y2,
  distance = 12
) {

  const dx = x2 - x1;
  const dy = y2 - y1;

  const len =
    Math.sqrt(
      dx * dx +
      dy * dy
    ) || 1;

  // Don't shorten tiny arrows

  if (
    len < distance * 2
  ) {

    return {
      x: x2,
      y: y2
    };
  }

  return {

    x:
      x2 -
      (dx / len) * distance,

    y:
      y2 -
      (dy / len) * distance
  };
}

function arrowPath(
  x1,
  y1,
  x2,
  y2,
  arrowIndex = 0
) {

  const dx = x2 - x1;
  const dy = y2 - y1;

  const distance =
    Math.sqrt(
      dx * dx +
      dy * dy
    );

  // Tiny arrows:
  // avoid artificial loops

  if (
    distance < 50
  ) {

    return `
      M ${x1} ${y1}
      L ${x2} ${y2}
    `;
  }

  const mostlyVertical =
    Math.abs(dy) >
    Math.abs(dx);

  const base =
    24 + arrowIndex * 6;

  let cx;
  let cy;

  if (mostlyVertical) {

    cx =
      x1 +
      dx * 0.35;

    cy =
      y1 +
      dy * 0.5;

    const side =
      dx >= 0
        ? 1
        : -1;

    cx +=
      side * base;

  } else {

    cx =
      x1 +
      dx * 0.5;

    cy =
      y1 +
      dy * 0.35;

    const side =
      dy >= 0
        ? 1
        : -1;

    cy +=
      side * base;
  }

  return `
    M ${x1} ${y1}
    Q ${cx} ${cy}
    ${x2} ${y2}
  `;
}

function resolveAnchor(
  refString,
  stepPos,
  step,
  role = 'to'
) {

  const ref =
    parseArrowRef(refString);

  if (!Object.hasOwn(step.species, ref.alias)) return null;

  const mol =
    resolveMol(
      ref.alias,
      step
    );

  const atom =
    getAtomPos(
      mol,
      ref,
      role
    );

  const origin =
    stepPos[
      ref.alias
    ];

  if (
    !origin
  ) {
    return null;
  }

  return {

    x:
      origin.x +
      atom.x,

    y:
      origin.y +
      atom.y
  };
}

function renderArrow(
  x1,
  y1,
  x2,
  y2,
  arrowIndex = 0
) {

  const adjusted =
    offsetEndpoint(
      x1,
      y1,
      x2,
      y2
    );

  const path =
    arrowPath(
      x1,
      y1,
      adjusted.x,
      adjusted.y,
      arrowIndex
    );

  return `
    <path
      d="${path}"
      fill="none"
      stroke="black"
      stroke-width="1.6"
      marker-end="url(#arrowhead)"
    />
  `;
}

export function render(mechanism, horizontal) {
  const labelBoxes = [];
  const steps = mechanism.steps;
  const laneMap =
    buildLaneMap({ steps });
  const positions =
    computePositions(
      steps,
      horizontal,
      laneMap
    );
  const { width, height } =
    computeCanvas(positions);
  let body = `
    <defs>
      <marker
        id="arrowhead"
        markerWidth="7"
        markerHeight="5"
        refX="6"
        refY="2.5"
        orient="auto"
        markerUnits="strokeWidth"
      >
        <polygon
          points="0 0, 7 2.5, 0 5"
          fill="black"
        />
      </marker>
    </defs>
  `;
  steps.forEach((step, si) => {
    const entities =
      buildRenderEntities(step);
    const aliases =
      getOrderedAliases(
        entities,
        laneMap
      );
    for (const alias of aliases) {
      const p =
        positions[si][alias];
      body += renderMolecule(
        alias,
        step,
        p.x,
        p.y,
        labelBoxes
      );
    }
    const arrowStep = {
      species: step.originalSpecies ?? step.species
    };
    step.arrows.forEach(
      (arrow, ai) => {

        if (!arrow.from || !arrow.to) {
         console.warn(
            '[mechlang] skipping malformed arrow with missing endpoint'
          );
          return;
        }

        const fromRef =
           resolveAnchor(
            arrow.from,
            positions[si],
            arrowStep,
            'from'
          );

        const toRef =
          resolveAnchor(
            arrow.to,
            positions[si],
            arrowStep,
            'to'
          );

        if (!fromRef || !toRef) return;

        let path;

        if (
          arrow.inferenceType === 'leaving'
        ) {

          const dx =
            toRef.x - fromRef.x;

          const dy =
            toRef.y - fromRef.y;

          const len =
            Math.sqrt(
              dx * dx +
              dy * dy
            ) || 1;

          const ux =
            dx / len;

          const uy =
            dy / len;

          const px =
            -uy;

          const py =
            dx / len;

          const endX =
            toRef.x +
            ux * 20 +
            px * 26;

          const endY =
            toRef.y +
            uy * 20 +
            py * 26;

          path =
            arrowPath(
              toRef.x +
              ux * 10 +
              px * 12,

              toRef.y +
              uy * 10 +
              py * 12,

              endX,
              endY,
              0
            );

        } else {

          path =
            arrowPath(
              fromRef.x,
              fromRef.y,
              toRef.x,
              toRef.y,
              ai
            );
        }

        body += `
          <path
            d="${path}"
            fill="none"
            stroke="black"
            stroke-width="1.6"
            marker-end="url(#arrowhead)"
          />
        `;

  });
  });
  return `
    <svg
      viewBox="0 0 ${width} ${height}"
      xmlns="http://www.w3.org/2000/svg"
    >
      ${body}
    </svg>
  `;
}

