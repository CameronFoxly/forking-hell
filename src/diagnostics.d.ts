export {};

declare global {
  interface Window {
    forkingHell: {
      tutorial(): {
        lesson: number; finished: boolean; elapsed: number; frame: number; prepared: boolean; caption: string;
        input: import('./simulation').Input; actionTime: number; total: number;
      } | null;
      snapshot(): {
        seed: number;
        x: number; y: number; time: number; depth: number; health: number; mapStart: number;
        paused: boolean; staged: string[]; converted: number; coinCount: number; started: boolean; gameOver: boolean; branchLimit: boolean;
        transition: 'branch' | 'merge' | null; animation: { clip: string; index: number; facing: number; hitFlash: import('./character').HitFlash };
        mergeCombo: number; airJumpAvailable: boolean; covered: string[];
        copilotRemaining: number;
      };
      collectibles(): { remaining: number; age: number; screenWidth: number; pickups: import('./simulation').Collectible[] };
      coinCollection(): {
        actionTime: number; count: number; pending: number;
        world: import('./simulation').Coin[];
        rendered: import('./renderer').WorldRenderer['coinDraws'];
        flights: import('./coin-flight').CoinFlight[];
        screen: import('./renderer').WorldRenderer['coinFlightScreens'];
        impacts: { id: string; at: number }[];
      };
      diagnostics(): {
        engine: string; shaderPasses: number; logical: number[]; physicalPixelScale: number; dpr: number;
        cameraX: number; visibleHazards: number; visibleShots: number; retainedShots: number; visibleEncounters: readonly string[];
        encounterPoses: ({ id: string; kind: import('./simulation').HazardKind } & ReturnType<typeof import('./simulation').hazardPose>)[];
        zoom: number; cameraOrigin: number[];
        tutorialTypography: import('./renderer').WorldRenderer['tutorialTypography'];
        shakePixels: number;
        worldPixelScales: number[];
        highlightedCopies: number; tuning: ReturnType<typeof import('./tuning').tuningDocument>;
        worldTarget: number[]; filterResolution: number[]; outputResolution: number[]; worldPixelPitch: number;
        crtActive: boolean; crtBudgetBlocked: boolean; reducedMotion: boolean;
        crtUniforms: ReturnType<typeof import('./crt-math').monitorUniforms> | null;
        cabinetLightSize: number[];
        startup: import('./startup').StartupFrame & { started: boolean; elapsed: number };
        splash: import('./splash').SplashFrame & { elapsed: number };
        coinCountScale: number;
        recordEligible: boolean;
        ranked: import('./leaderboard-client').RankedState;
        motionDraws: number; jumpParticles: number; powerGhosts: number;
        retainedCoins: number; activeBranches: number; averageFrameMs: number;
      };
      projectiles(): {
        time: number;
        sources: {
          id: string; branchId: number; sourceId: string; muzzle: { x: number; y: number };
          pivot: { x: number; y: number }; aim: { x: number; y: number }; charge: number; nextShot: number;
          converted: boolean; active: boolean;
        }[];
        shots: (import('./simulation').Shot & { pose: { x: number; y: number } })[];
      };
    };
  }
}
