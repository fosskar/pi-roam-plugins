{
  description = "Custom plugins for Pi Roam";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    nixbot = {
      url = "github:Mic92/nixbot";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      nixbot,
    }:
    let
      inherit (nixpkgs) lib;
      systems = [
        "x86_64-linux"
        "aarch64-linux"
      ];
      forAllSystems = f: lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
      treefmtFor = forAllSystems (pkgs: pkgs.treefmt.withConfig ./nix/treefmt.nix);

      pluginSrc = lib.fileset.toSource {
        root = ./.;
        fileset = lib.fileset.unions [
          ./automation
          ./homelab
          ./live-rail
          ./netbird-share
          ./notifications
          ./orchestrator
          ./sand-recall
          ./session-titles
          ./voice
          ./package.json
          ./biome.json
          ./tsconfig.json
          ./LICENSE
          ./README.md
        ];
      };
    in
    {
      packages = forAllSystems (pkgs: rec {
        pi-roam-plugins = pkgs.stdenvNoCC.mkDerivation {
          pname = "pi-roam-plugins";
          version = "0.1.0";
          src = pluginSrc;

          dontBuild = true;

          installPhase = ''
            runHook preInstall
            mkdir -p $out
            cp -r . $out/
            runHook postInstall
          '';

          meta = {
            description = "Custom plugins for Pi Roam";
            license = lib.licenses.mit;
          };
        };
        default = pi-roam-plugins;
      });

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [
            pkgs.nodejs
            treefmtFor.${pkgs.stdenv.hostPlatform.system}
          ];
        };
      });

      checks = forAllSystems (
        pkgs:
        let
          inherit (pkgs.stdenv.hostPlatform) system;
        in
        {
          formatting = treefmtFor.${system}.check self;
          inherit (self.packages.${system}) pi-roam-plugins;
        }
      );

      formatter = treefmtFor;

      herculesCI = import ./nix/effects.nix {
        pkgs = nixpkgs.legacyPackages.x86_64-linux;
        inherit nixbot;
      };
    };
}
