import type { Vec3 } from '@ldv/shared';

/**
 * Todos os parâmetros físicos ficam aqui (agents.md §17): balanceamento sem tocar nas fórmulas.
 * Unidades SI: metros, segundos, quilogramas, newtons, graus onde indicado.
 */
export interface WorldConfig {
  gravity: number; // m/s²
  airDensity: number; // kg/m³
  groundZ: number; // altura do chão
}

export interface KiteConfig {
  mass: number; // kg
  area: number; // m² (área aerodinâmica)
  liftCoefficient: number; // pico de CL (CL = liftCoefficient * sin(2α))
  dragCoefficient: number; // CD máximo (placa perpendicular ao vento)
  minDragFraction: number; // fração de CD com α = 0 (arrasto de forma)
  stallAngleDeg: number; // α a partir do qual a sustentação cai
  stallBlendDeg: number; // largura da transição para o estol
  stallLiftRetention: number; // fração da sustentação mantida em estol total (0..1)
  trimAngleDeg: number; // α de equilíbrio com comando neutro
  minAngleDeg: number;
  maxAngleDeg: number;
  maxPitchOffsetDeg: number; // variação de α por comando de pitch = ±1
  maxBankDeg: number; // inclinação máxima da sustentação por comando de direção = 1
  stabilityGain: number; // torque restaurador ∝ q * área * gain
  keelGain: number; // alinhamento da "ponta" da pipa para cima
  angularDamping: number; // N·m·s
  inertia: number; // kg·m² (escalar)
  groundFriction: number; // 1/s, atrito quando a pipa está no chão
  freeStabilityFactor: number; // fração da estabilidade aerodinâmica após o rompimento da linha
}

export interface TetherConfig {
  /** Linha provisória da Etapa 2 (mola-amortecedor). Substituída pelo StringPhysics na Etapa 3. */
  stiffness: number; // N/m
  damping: number; // N·s/m
  initialLength: number; // m
  minLength: number;
  maxLength: number;
  reelSpeed: number; // m/s, recolhimento/soltura contínuos
  maxTension: number; // N, apenas para telemetria/limite da Etapa 2
}

/** Linha física XPBD (StringPhysics). Fórmulas em docs/etapa-3-fisica-da-linha.md. */
export interface LineConfig {
  totalLength: number; // m, comprimento total no carretel
  initialLength: number; // m, comprimento liberado no início
  minLength: number; // m, mínimo liberado
  segmentLength: number; // m, comprimento-alvo de cada segmento (o primeiro, junto ao carretel, varia)
  linearDensity: number; // kg/m (massa por segmento = densidade * comprimento)
  axialStiffness: number; // N, EA: compliance do segmento = comprimento / EA (elasticidade)
  bendCompliance: number; // m/N, flexibilidade: maior = mais mole
  bendStraightness: number; // 0..1, corda do trio de partículas que ainda não sofre resistência
  damping: number; // 1/s, amortecimento interno da velocidade
  diameter: number; // m
  dragCoefficient: number; // arrasto transversal do vento sobre a linha
  maxStrength: number; // N, resistência máxima à tração (usada pelo CuttingSystem, Etapa 4)
  reelSpeed: number; // m/s
  iterations: number; // iterações Gauss-Seidel por subpasso
  groundFriction: number; // 1/s
  collisionRadius: number; // m, raio de colisão do segmento (separado do diâmetro visual)
  abrasiveness: number; // quanto esta linha desgasta a outra (cerol > comum)
  wearResistance: number; // quanto resiste ao desgaste
}

/** Combate: colisão entre linhas, atrito, desgaste e rompimento (Etapa 4). */
export interface CombatConfig {
  contactMargin: number; // m, distância de captura de pares antes do subpasso (evita atravessar)
  cellSize: number; // m, célula do broad phase espacial
  lineFriction: number; // coeficiente de atrito entre linhas
  wearCoefficient: number; // 1/J: Wear = wearCoefficient · FrictionPower · Δt (fração de integridade)
  overloadRate: number; // 1/s por unidade de excesso (T/maxStrength − 1)
  normalForceSmoothingS: number; // s, filtro da força normal de contato
  tensionSmoothingS: number; // s, filtro da tensão usada na sobrecarga
  breakKick: number; // rad/s por N de tensão liberada no rompimento (perda de estabilidade)
}

export interface ControlConfig {
  commandSlewPerSecond: number; // taxa máxima de variação dos comandos (unid/s)
  aimDistanceScale: number; // m de erro para saturar o comando
  predictionS: number; // s, antecipação pela velocidade (amortecimento do controlador)
  fineAdjustFactor: number; // multiplicador do botão direito
  lateralAdjust: number; // contribuição de A/D (0..1)
  quickPull: {
    reelBoost: number; // m/s extra de recolhimento durante a puxada
    pitchBoost: number; // comando de pitch adicional
    durationS: number;
    cooldownS: number;
  };
}

export interface WindZoneShelter {
  min: Vec3;
  max: Vec3;
  factor: number; // fração do vento que resta dentro da região (0..1)
  falloff: number; // m, transição suave na borda
}

export interface WindZoneUpdraft {
  x: number;
  y: number;
  radius: number;
  falloff: number;
  strength: number; // m/s no centro
  maxHeight: number; // m, a corrente se dissipa até esta altura
}

export interface WindConfig {
  seed: number;
  baseSpeed: number; // m/s
  directionDeg: number; // direção PARA onde o vento sopra (0° = +X, 90° = +Y)
  directionDriftDeg: number;
  directionDriftPeriodS: number;
  gustAmplitude: number; // fração da velocidade base
  gustPeriodS: number;
  gustTravelSpeed: number; // m/s, velocidade com que a frente de rajada atravessa o mapa
  turbulenceIntensity: number; // fração da velocidade base
  turbulenceScale: number; // m
  turbulenceTimeScale: number; // s
  baseUpdraft: number; // m/s
  shelters: WindZoneShelter[];
  updrafts: WindZoneUpdraft[];
}

export interface PhysicsConfig {
  world: WorldConfig;
  kite: KiteConfig;
  tether: TetherConfig;
  line: LineConfig;
  combat: CombatConfig;
  control: ControlConfig;
  wind: WindConfig;
  /** Passo fixo (agents.md §6). */
  stepHz: number;
  substeps: number;
}

export const defaultPhysicsConfig: PhysicsConfig = {
  world: { gravity: 9.81, airDensity: 1.225, groundZ: 0 },
  kite: {
    mass: 0.2,
    area: 0.35,
    liftCoefficient: 1.2,
    dragCoefficient: 1.1,
    minDragFraction: 0.12,
    stallAngleDeg: 38,
    stallBlendDeg: 10,
    stallLiftRetention: 0.55,
    trimAngleDeg: 22,
    minAngleDeg: 4,
    maxAngleDeg: 40,
    maxPitchOffsetDeg: 14,
    maxBankDeg: 45,
    stabilityGain: 0.35,
    keelGain: 0.02,
    angularDamping: 0.35,
    inertia: 0.012,
    groundFriction: 3,
    freeStabilityFactor: 0.2,
  },
  tether: {
    stiffness: 90,
    damping: 6,
    initialLength: 30,
    minLength: 2,
    maxLength: 120,
    reelSpeed: 4,
    maxTension: 120,
  },
  line: {
    totalLength: 120,
    initialLength: 30,
    minLength: 2,
    segmentLength: 1,
    linearDensity: 0.0008,
    axialStiffness: 2500,
    bendCompliance: 0.02,
    bendStraightness: 0.985,
    damping: 0.6,
    diameter: 0.0007,
    dragCoefficient: 1.2,
    maxStrength: 110,
    reelSpeed: 4,
    iterations: 4,
    groundFriction: 4,
    collisionRadius: 0.03,
    abrasiveness: 1,
    wearResistance: 1,
  },
  combat: {
    contactMargin: 0.3,
    cellSize: 2,
    lineFriction: 0.35,
    wearCoefficient: 0.025,
    overloadRate: 4,
    normalForceSmoothingS: 0.05,
    tensionSmoothingS: 0.03,
    breakKick: 0.15,
  },
  control: {
    commandSlewPerSecond: 3,
    aimDistanceScale: 12,
    predictionS: 0.9,
    fineAdjustFactor: 0.4,
    lateralAdjust: 0.5,
    quickPull: { reelBoost: 6, pitchBoost: 0.5, durationS: 0.35, cooldownS: 2 },
  },
  wind: {
    seed: 1,
    baseSpeed: 6,
    directionDeg: 0,
    directionDriftDeg: 12,
    directionDriftPeriodS: 31,
    gustAmplitude: 0.35,
    gustPeriodS: 7,
    gustTravelSpeed: 8,
    turbulenceIntensity: 0.12,
    turbulenceScale: 12,
    turbulenceTimeScale: 4,
    baseUpdraft: 0.3,
    shelters: [],
    updrafts: [],
  },
  stepHz: 60,
  substeps: 4,
};

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object ? DeepPartial<T[K]> : T[K] };

/** Sobrescreve valores da configuração padrão sem alterar o objeto original. */
export function mergeConfig(overrides: DeepPartial<PhysicsConfig> = {}, base: PhysicsConfig = defaultPhysicsConfig): PhysicsConfig {
  const merge = (a: any, b: any): any => {
    if (b === undefined) return a;
    if (Array.isArray(b) || typeof b !== 'object' || b === null) return b;
    const out: any = { ...a };
    for (const k of Object.keys(b)) out[k] = merge(a?.[k], b[k]);
    return out;
  };
  return merge(base, overrides) as PhysicsConfig;
}
