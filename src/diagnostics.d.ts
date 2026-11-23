export {};

declare global {
  interface Window {
    forkingHell: {
      tutorial(): {
        lesson: number; finished: boolean; elapsed: number; frame: number; prepared: boolean; caption: string;
        input: import('./simulation').Input; actionTime: number;
      } | null;
      snapshot(): {
        x: number; y: number; time: number; depth: number; health: number; score: number; mapStart: number;
        paused: boolean; staged: string[]; converted: number; coins: number; started: boolean; gameOver: boolean;
        transition: 'branch' | 'merge' | null; animation: { clip: string; index: number; facing: number };
        mergeCombo: number; airJumpAvailable: boolean; covered: string[];
      };
      diagnostics(): {
        engine: string; shaderPasses: number; logical: number[]; physicalPixelScale: number; dpr: number;
        cameraX: number; visibleHazards: number; visibleShots: number; retainedShots: number; visibleEncounters: readonly string[];
        encounterPoses: ({ id: string; kind: import('./simulation').HazardKind } & ReturnType<typeof import('./simulation').hazardPose>)[];
        zoom: number; cameraOrigin: number[];
        worldPixelScales: number[];
        highlightedCopies: number; tuning: ReturnType<typeof import('./tuning').tuningDocument>;
        worldTarget: number[]; filterResolution: number[]; outputResolution: number[]; worldPixelPitch: number;
        crtActive: boolean; crtBudgetBlocked: boolean; reducedMotion: boolean;
        crtUniforms: ReturnType<typeof import('./crt-math').monitorUniforms> | null;
        motionDraws: number; jumpParticles: number;
        retainedCoins: number; activeBranches: number; averageFrameMs: number;
      };
      projectiles(): {
        time: number;
        sources: { id: string; branchId: number; sourceId: string; muzzle: { x: number; y: number }; converted: boolean; active: boolean }[];
        shots: (import('./simulation').Shot & { pose: { x: number; y: number } })[];
      };
    };
  }
}
