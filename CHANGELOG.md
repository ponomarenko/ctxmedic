# Changelog

## [0.30.2](https://github.com/ponomarenko/ctxmedic/compare/v0.30.1...v0.30.2) (2026-12-23)


### Documentation

* build the site with VitePress, with a menu, search and a new home page ([#205](https://github.com/ponomarenko/ctxmedic/issues/205)) ([0a15ef8](https://github.com/ponomarenko/ctxmedic/commit/0a15ef8e49c3349c02ed12a93108b6483d61d6ba))
* fix the site's navigation, rule index and demo, and add a social card ([#207](https://github.com/ponomarenko/ctxmedic/issues/207)) ([6781553](https://github.com/ponomarenko/ctxmedic/commit/6781553a0472a012c3bb38af5d14d7fad5721dbd))
* stop the site from jumping when search opens ([#208](https://github.com/ponomarenko/ctxmedic/issues/208)) ([9adf60f](https://github.com/ponomarenko/ctxmedic/commit/9adf60f7957b7d8b8bf58f65abab81f607238f10))

## [0.30.1](https://github.com/ponomarenko/ctxmedic/compare/v0.30.0...v0.30.1) (2026-12-23)


### Documentation

* add a GitHub Pages site with a home page and the rule docs ([#203](https://github.com/ponomarenko/ctxmedic/issues/203)) ([e7771c1](https://github.com/ponomarenko/ctxmedic/commit/e7771c14f93723f609e1419b04f1cc402fc93632))
* fix the rule card path in CONTRIBUTING.md ([#201](https://github.com/ponomarenko/ctxmedic/issues/201)) ([491a8ca](https://github.com/ponomarenko/ctxmedic/commit/491a8ca32d0982ec90c0a870259cb53409f3f362))
* verify the site in Google Search Console ([#204](https://github.com/ponomarenko/ctxmedic/issues/204)) ([b0f9bb9](https://github.com/ponomarenko/ctxmedic/commit/b0f9bb9886ff33f789ad8a274db7e7f68a1d56d4))

## [0.30.0](https://github.com/ponomarenko/ctxmedic/compare/v0.29.3...v0.30.0) (2026-12-23)


### Features

* **cli:** checkup --badge prints a Health Score badge, and the README leads with cost ([#194](https://github.com/ponomarenko/ctxmedic/issues/194)) ([b1b7d61](https://github.com/ponomarenko/ctxmedic/commit/b1b7d61522925cdc2724713e6521edfa35a6c1b9))

## [0.29.3](https://github.com/ponomarenko/ctxmedic/compare/v0.29.2...v0.29.3) (2026-12-23)


### Bug Fixes

* **core:** skill and duplicate rules handle non-English text, merge keeps short lines ([#192](https://github.com/ponomarenko/ctxmedic/issues/192)) ([58beed8](https://github.com/ponomarenko/ctxmedic/commit/58beed8198c7efe251516cbee0dc653c62d4b579))
* run CI on Windows, and fix paths and symlink fixes there ([#193](https://github.com/ponomarenko/ctxmedic/issues/193)) ([296ee1a](https://github.com/ponomarenko/ctxmedic/commit/296ee1a9db5c0a50c1968dfca5bc6cd20ea74167))


### Build System

* Bump hono from 4.13.23 to 4.13.26 ([#190](https://github.com/ponomarenko/ctxmedic/issues/190)) ([a7c70b8](https://github.com/ponomarenko/ctxmedic/commit/a7c70b8e15df9c86460818fa666b3f0abec8ac6c))

## [0.29.2](https://github.com/ponomarenko/ctxmedic/compare/v0.29.1...v0.29.2) (2026-12-08)


### Bug Fixes

* rendering fixes and README launch media (GIF, Web UI screenshots, demo project) ([#188](https://github.com/ponomarenko/ctxmedic/issues/188)) ([7d442ca](https://github.com/ponomarenko/ctxmedic/commit/7d442ca7c5d6a8e28aae4dd48ff2f529bb29705a))

## [0.29.1](https://github.com/ponomarenko/ctxmedic/compare/v0.29.0...v0.29.1) (2026-12-03)


### Documentation

* Team / Enterprise edition design (ADR-057 to ADR-060) ([#181](https://github.com/ponomarenko/ctxmedic/issues/181)) ([ced5295](https://github.com/ponomarenko/ctxmedic/commit/ced5295f9a2b96e02bf17dabd1edbb48684326e9))

## [0.29.0](https://github.com/ponomarenko/ctxmedic/compare/v0.28.0...v0.29.0) (2026-12-03)


### Features

* **cli:** ctxmedic history shows score and cost trends with sparklines ([#180](https://github.com/ponomarenko/ctxmedic/issues/180)) ([0b9975f](https://github.com/ponomarenko/ctxmedic/commit/0b9975f649156788fb5cf75353e218e81e69cb2c))
* **cli:** programmatic API: import { checkup, examine } from "ctxmedic" ([#178](https://github.com/ponomarenko/ctxmedic/issues/178)) ([5e40790](https://github.com/ponomarenko/ctxmedic/commit/5e407907827b840d698bc46db0261e0a859584a6))

## [0.28.0](https://github.com/ponomarenko/ctxmedic/compare/v0.27.0...v0.28.0) (2026-12-02)


### Features

* **cli:** ctxmedic capabilities, and a test that holds the shipped bundle to "no network" ([#174](https://github.com/ponomarenko/ctxmedic/issues/174)) ([ecf81eb](https://github.com/ponomarenko/ctxmedic/commit/ecf81eb7531d0e6aaf5803782b694a7497dfe2be))
* **cli:** ctxmedic explain &lt;RULE&gt; prints a rule's why, example and effective options ([#171](https://github.com/ponomarenko/ctxmedic/issues/171)) ([09ecc1b](https://github.com/ponomarenko/ctxmedic/commit/09ecc1bd6a0d5beed459188b4ecf28addfc0f9ed))
* **cli:** ctxmedic init writes starter instruction files that pass every rule ([#176](https://github.com/ponomarenko/ctxmedic/issues/176)) ([70347da](https://github.com/ponomarenko/ctxmedic/commit/70347da0c0485418b35f7fe65506d2f0504177da))
* **cli:** ctxmedic install/uninstall let an agent run a checkup on request ([#177](https://github.com/ponomarenko/ctxmedic/issues/177)) ([d635ae6](https://github.com/ponomarenko/ctxmedic/commit/d635ae6d73f88e534b092a75f9adf4d510218dca))
* **cli:** ctxmedic statusline prints score and today's cost for an agent's status bar ([#173](https://github.com/ponomarenko/ctxmedic/issues/173)) ([db83438](https://github.com/ponomarenko/ctxmedic/commit/db834380256ff5352fa3f6be7edb29fc41b38002))
* **cli:** pre-commit hook recipes and checkup --fail-on ([#175](https://github.com/ponomarenko/ctxmedic/issues/175)) ([94b20b9](https://github.com/ponomarenko/ctxmedic/commit/94b20b9951c992441d54b78b1828d166c77a72f3))

## [0.27.0](https://github.com/ponomarenko/ctxmedic/compare/v0.26.1...v0.27.0) (2026-12-02)


### Features

* **finops:** corpus script measures FIN_* hit rates and savings on real session logs ([#170](https://github.com/ponomarenko/ctxmedic/issues/170)) ([e8d35ff](https://github.com/ponomarenko/ctxmedic/commit/e8d35ff246a2b188c5d7a1ae5d47c828b5866f28))
* **finops:** FIN_LARGE_IMAGE flags screenshots sent at full resolution ([#169](https://github.com/ponomarenko/ctxmedic/issues/169)) ([9a9fb0e](https://github.com/ponomarenko/ctxmedic/commit/9a9fb0e19e05f3f3a985c37cad4e6d2c64a7b687))
* **finops:** FIN_LARGE_READ prices large file reads carried in the prompt cache ([#166](https://github.com/ponomarenko/ctxmedic/issues/166)) ([d1db026](https://github.com/ponomarenko/ctxmedic/commit/d1db0263e54c93238126c085717cbc65700c73c4))
* **finops:** FIN_REPEATED_FETCH flags URLs fetched again in one session ([#164](https://github.com/ponomarenko/ctxmedic/issues/164)) ([85fc89d](https://github.com/ponomarenko/ctxmedic/commit/85fc89d32b0c2744da4a2245cf1416745fad9934))
* **finops:** price cache writes by the 1-hour share in all carried-cost detectors ([#168](https://github.com/ponomarenko/ctxmedic/issues/168)) ([384dc18](https://github.com/ponomarenko/ctxmedic/commit/384dc1815b4981ef0b078e4c8bfbf47be1a2f43a))

## [0.26.1](https://github.com/ponomarenko/ctxmedic/compare/v0.26.0...v0.26.1) (2026-12-02)


### Build System

* Bump @clack/prompts from 0.9.1 to 1.9.0 ([#145](https://github.com/ponomarenko/ctxmedic/issues/145)) ([5d8a581](https://github.com/ponomarenko/ctxmedic/commit/5d8a581d7fcfed57403f66827b5f4dd45232eda4))
* Bump @vitejs/plugin-react from 4.7.0 to 6.3.0 ([#146](https://github.com/ponomarenko/ctxmedic/issues/146)) ([e771807](https://github.com/ponomarenko/ctxmedic/commit/e771807d6201fffd04b0196424c6eb778885f6fd))
* bump react to 19 to match react-dom 19 ([#163](https://github.com/ponomarenko/ctxmedic/issues/163)) ([0d472f2](https://github.com/ponomarenko/ctxmedic/commit/0d472f28ff4ed663f4ef75f53fda927b5cf8e138))
* Bump react-dom and @types/react-dom ([#148](https://github.com/ponomarenko/ctxmedic/issues/148)) ([1f78963](https://github.com/ponomarenko/ctxmedic/commit/1f789632aa75a4b066e6f5e1d8718f20b791c885))
* Bump the minor-and-patch group with 4 updates ([#144](https://github.com/ponomarenko/ctxmedic/issues/144)) ([106c5d7](https://github.com/ponomarenko/ctxmedic/commit/106c5d7bdee71056c97763f75f29ef970afffd67))
* Bump typescript from 5.9.3 to 6.0.3 ([#147](https://github.com/ponomarenko/ctxmedic/issues/147)) ([97425da](https://github.com/ponomarenko/ctxmedic/commit/97425da57a74aa8327987dca8eafead791b6df6d))
* drop deprecated baseUrl so TypeScript 6 compiles ([#162](https://github.com/ponomarenko/ctxmedic/issues/162)) ([f9300bf](https://github.com/ponomarenko/ctxmedic/commit/f9300bf8d8547f4b95c975d17a3eaa8bf4f3692a))

## [0.26.0](https://github.com/ponomarenko/ctxmedic/compare/v0.25.1...v0.26.0) (2026-12-02)


### Features

* **core:** INFO_SKILL_STRUCTURE flags procedure skills without steps, checks or recovery ([#157](https://github.com/ponomarenko/ctxmedic/issues/157)) ([b204b2a](https://github.com/ponomarenko/ctxmedic/commit/b204b2a0548d2adf5d2e7fa6f01a9ca53b4e233c))
* **core:** WARN_SKILL_BUDGET flags skill descriptions that add up past a budget ([#155](https://github.com/ponomarenko/ctxmedic/issues/155)) ([bfbfa18](https://github.com/ponomarenko/ctxmedic/commit/bfbfa18554ab2138cefc26749111fc2c1131eb09))
* **finops:** skill usage from session logs (FIN_COSTLY_SKILL, FIN_UNUSED_SKILL, FIN_REPEATED_SKILL) ([#159](https://github.com/ponomarenko/ctxmedic/issues/159)) ([06bf4ba](https://github.com/ponomarenko/ctxmedic/commit/06bf4ba02f1f4dc3d6aad24eb7fcee641bff9817))


### Bug Fixes

* **core:** dedupe symlinked files under a symlinked root (macOS /var) ([#158](https://github.com/ponomarenko/ctxmedic/issues/158)) ([573fb19](https://github.com/ponomarenko/ctxmedic/commit/573fb19e43235e313ef679e135d7c95ed1c9e207))

## [0.25.1](https://github.com/ponomarenko/ctxmedic/compare/v0.25.0...v0.25.1) (2026-12-02)


### Continuous Integration

* Bump actions/create-github-app-token from 3.3.0 to 3.4.0 ([#143](https://github.com/ponomarenko/ctxmedic/issues/143)) ([4b248a1](https://github.com/ponomarenko/ctxmedic/commit/4b248a16dca157155fc64d68e69a5d61290ab244))

## [0.25.0](https://github.com/ponomarenko/ctxmedic/compare/v0.24.0...v0.25.0) (2026-12-01)


### Features

* **finops:** FIN_LARGE_OUTPUT flags long test, install, build and lint output ([#151](https://github.com/ponomarenko/ctxmedic/issues/151)) ([c0feab5](https://github.com/ponomarenko/ctxmedic/commit/c0feab58b9628f81bf865917447c3320cab4188d))

## [0.24.0](https://github.com/ponomarenko/ctxmedic/compare/v0.23.0...v0.24.0) (2026-12-01)


### Features

* **finops:** FIN_COMPACTION_REREAD flags files read again after compaction ([#149](https://github.com/ponomarenko/ctxmedic/issues/149)) ([4075ff5](https://github.com/ponomarenko/ctxmedic/commit/4075ff58b730bced98d345e7e83e4bbb1c030e8d))

## [0.23.0](https://github.com/ponomarenko/ctxmedic/compare/v0.22.0...v0.23.0) (2026-11-30)


### Features

* **finops:** FIN_REPEATED_COMMAND flags commands re-run with nothing changed in between ([#141](https://github.com/ponomarenko/ctxmedic/issues/141)) ([774ea51](https://github.com/ponomarenko/ctxmedic/commit/774ea515654abc133620b004d62c7ba7aba0d46d))

## [0.22.0](https://github.com/ponomarenko/ctxmedic/compare/v0.21.0...v0.22.0) (2026-11-30)


### Features

* **finops:** FIN_REPEATED_READ flags reads of files that had not changed ([#139](https://github.com/ponomarenko/ctxmedic/issues/139)) ([50b6158](https://github.com/ponomarenko/ctxmedic/commit/50b6158fb8479b381280b0c68390d8e46e925f91))

## [0.21.0](https://github.com/ponomarenko/ctxmedic/compare/v0.20.0...v0.21.0) (2026-11-30)


### Features

* **clinical:** consult --ai asks for contradictions and shorter rewrites, checked against the files ([#137](https://github.com/ponomarenko/ctxmedic/issues/137)) ([6b8eb7c](https://github.com/ponomarenko/ctxmedic/commit/6b8eb7ca625c25afb148f5ebd53cfb8eb3ed1a00))

## [0.20.0](https://github.com/ponomarenko/ctxmedic/compare/v0.19.0...v0.20.0) (2026-11-30)


### Features

* **core:** lock security rules against project config ([#135](https://github.com/ponomarenko/ctxmedic/issues/135)) ([ee7377e](https://github.com/ponomarenko/ctxmedic/commit/ee7377eb5670cf7d9582dd2521882f3bc3b85aac))

## [0.19.0](https://github.com/ponomarenko/ctxmedic/compare/v0.18.0...v0.19.0) (2026-11-29)


### Features

* **core:** INFO_PATH_SCOPED_INSTRUCTION suggests folder-scoped rules for one-folder instructions ([#133](https://github.com/ponomarenko/ctxmedic/issues/133)) ([0366623](https://github.com/ponomarenko/ctxmedic/commit/0366623ad985ada738006987be5a68221b59aa51))

## [0.18.0](https://github.com/ponomarenko/ctxmedic/compare/v0.17.0...v0.18.0) (2026-11-29)


### Features

* **core:** INFO_OFF_STACK_INSTRUCTION flags instructions for a stack the project does not use ([#131](https://github.com/ponomarenko/ctxmedic/issues/131)) ([82e3f27](https://github.com/ponomarenko/ctxmedic/commit/82e3f27bf1ce4cb58982996889619daea969e2ec))

## [0.17.0](https://github.com/ponomarenko/ctxmedic/compare/v0.16.0...v0.17.0) (2026-11-29)


### Features

* **core:** WARN_TOOLCHAIN_OVERLAP flags instructions that restate or contradict the toolchain ([#129](https://github.com/ponomarenko/ctxmedic/issues/129)) ([591461a](https://github.com/ponomarenko/ctxmedic/commit/591461a3a2da82a7d04e8e9b9fafaa3c4c639e67))

## [0.16.0](https://github.com/ponomarenko/ctxmedic/compare/v0.15.0...v0.16.0) (2026-11-29)


### Features

* **core:** WARN_SKILL_BUDGET flags oversized skills and overlapping triggers ([#127](https://github.com/ponomarenko/ctxmedic/issues/127)) ([f845c26](https://github.com/ponomarenko/ctxmedic/commit/f845c2641e0f661c5304272f2dada120635e82fc))

## [0.15.0](https://github.com/ponomarenko/ctxmedic/compare/v0.14.0...v0.15.0) (2026-11-29)


### Features

* **core:** token budget by section type, with checkup --tokens and a UI tab ([#125](https://github.com/ponomarenko/ctxmedic/issues/125)) ([21f65cf](https://github.com/ponomarenko/ctxmedic/commit/21f65cfeb5cae919c9731ce9e8478e7a848fc5c6))

## [0.14.0](https://github.com/ponomarenko/ctxmedic/compare/v0.13.0...v0.14.0) (2026-11-29)


### Features

* **core:** INFO_NO_EFFECT_INSTRUCTION flags instructions with nothing to act on ([#124](https://github.com/ponomarenko/ctxmedic/issues/124)) ([d7655f7](https://github.com/ponomarenko/ctxmedic/commit/d7655f7dce6e0a4fe6168bf0051711f184f4d120))
* **core:** WARN_REPEATED_INSTRUCTION flags repeats within a harness ([#122](https://github.com/ponomarenko/ctxmedic/issues/122)) ([b206b18](https://github.com/ponomarenko/ctxmedic/commit/b206b1849747a7f461f8e5cc9d8bfe8fcfa9dc5c))

## [0.13.0](https://github.com/ponomarenko/ctxmedic/compare/v0.12.0...v0.13.0) (2026-11-26)


### Features

* **core:** WARN_STALE_REFERENCE flags paths and scripts that no longer exist ([#120](https://github.com/ponomarenko/ctxmedic/issues/120)) ([d55ddc1](https://github.com/ponomarenko/ctxmedic/commit/d55ddc1e2eb1a3ee0211248e1bcf71be293f2235))


### Documentation

* **roadmap:** tick v0.4 Rule ecosystem ([#119](https://github.com/ponomarenko/ctxmedic/issues/119)) ([d6fac4b](https://github.com/ponomarenko/ctxmedic/commit/d6fac4b95d5cf98a572c07cb6015d1d357ed8eb7))

## [0.12.0](https://github.com/ponomarenko/ctxmedic/compare/v0.11.0...v0.12.0) (2026-11-26)


### Features

* **core:** load rules from npm plugins, opt-in per run ([#118](https://github.com/ponomarenko/ctxmedic/issues/118)) ([2d7c352](https://github.com/ponomarenko/ctxmedic/commit/2d7c352520e0793ec564532ddd5abf9e9d8e88b1))
* **core:** namespaced rule ids for external rules ([#116](https://github.com/ponomarenko/ctxmedic/issues/116)) ([5ebcdc8](https://github.com/ponomarenko/ctxmedic/commit/5ebcdc8ebb619c9c865f45e4c96a4bed8dab62a1))

## [0.11.0](https://github.com/ponomarenko/ctxmedic/compare/v0.10.0...v0.11.0) (2026-11-26)


### Features

* **core:** extends with built-in presets (recommended, strict) ([#115](https://github.com/ponomarenko/ctxmedic/issues/115)) ([2103add](https://github.com/ponomarenko/ctxmedic/commit/2103add61f62bc3c640aed4c613322f15c4efd73))
* **core:** line-level disable comments and unused disable report ([#113](https://github.com/ponomarenko/ctxmedic/issues/113)) ([149913b](https://github.com/ponomarenko/ctxmedic/commit/149913b8695b9748f7f1e29c59a0121149fadaab))

## [0.10.0](https://github.com/ponomarenko/ctxmedic/compare/v0.9.0...v0.10.0) (2026-11-26)


### Features

* **cli:** ctxmedic rules lists rules and the effective config ([#111](https://github.com/ponomarenko/ctxmedic/issues/111)) ([f8c7ca0](https://github.com/ponomarenko/ctxmedic/commit/f8c7ca07419bb09e294c3d7b1c48b5de0dbed4cb))

## [0.9.0](https://github.com/ponomarenko/ctxmedic/compare/v0.8.0...v0.9.0) (2026-11-26)


### Features

* **core:** JSON Schema for ctxmedic.config.json ([#109](https://github.com/ponomarenko/ctxmedic/issues/109)) ([32d62af](https://github.com/ponomarenko/ctxmedic/commit/32d62afc3d7562a3f62ae213bc126ca456583b59))

## [0.8.0](https://github.com/ponomarenko/ctxmedic/compare/v0.7.0...v0.8.0) (2026-11-26)


### Features

* **finops:** FIN_* detectors take options from ctxmedic.config.json ([#107](https://github.com/ponomarenko/ctxmedic/issues/107)) ([66ba301](https://github.com/ponomarenko/ctxmedic/commit/66ba301967a0bcddd31fd6e05a8093aa712d3c19))

## [0.7.0](https://github.com/ponomarenko/ctxmedic/compare/v0.6.0...v0.7.0) (2026-11-26)


### Features

* **server:** live UI updates over Server-Sent Events ([#97](https://github.com/ponomarenko/ctxmedic/issues/97)) ([4e69638](https://github.com/ponomarenko/ctxmedic/commit/4e69638bc8488f6517281ba518862bcc5829b8bc))


### Documentation

* **roadmap:** tick v0.3 and link the v0.4 issues ([#106](https://github.com/ponomarenko/ctxmedic/issues/106)) ([7bb06aa](https://github.com/ponomarenko/ctxmedic/commit/7bb06aa7e131c1a16cd6eb6983857e444cb610db))

## [0.6.0](https://github.com/ponomarenko/ctxmedic/compare/v0.5.1...v0.6.0) (2026-11-26)


### Features

* **ui:** automatic graph layout, scope groups and a legend ([#95](https://github.com/ponomarenko/ctxmedic/issues/95)) ([9c1fe92](https://github.com/ponomarenko/ctxmedic/commit/9c1fe9247bf297923e5449d673b0876b9598a762))

## [0.5.1](https://github.com/ponomarenko/ctxmedic/compare/v0.5.0...v0.5.1) (2026-11-26)


### Documentation

* **spec:** reconstruct the missing stages and compare the spec with the build ([#93](https://github.com/ponomarenko/ctxmedic/issues/93)) ([5aa4e45](https://github.com/ponomarenko/ctxmedic/commit/5aa4e45112be92d56561e2359670c2ab9132798c))

## [0.5.0](https://github.com/ponomarenko/ctxmedic/compare/v0.4.1...v0.5.0) (2026-11-26)


### Features

* **clinical:** stream consult --ai with idle timeout and refusal fallback ([#90](https://github.com/ponomarenko/ctxmedic/issues/90)) ([a44c691](https://github.com/ponomarenko/ctxmedic/commit/a44c6915fb8786361876b2a59b6c01d79e0d1fb4))


### Documentation

* **roadmap:** tick the closed v0.2 items ([#92](https://github.com/ponomarenko/ctxmedic/issues/92)) ([e5dffda](https://github.com/ponomarenko/ctxmedic/commit/e5dffda6fdd8d54b2986bf4c9e73f7d8c624dc23))

## [0.4.1](https://github.com/ponomarenko/ctxmedic/compare/v0.4.0...v0.4.1) (2026-11-23)


### Documentation

* **roadmap:** add content diagnostics, session waste and adoption milestones ([#88](https://github.com/ponomarenko/ctxmedic/issues/88)) ([97e4ef9](https://github.com/ponomarenko/ctxmedic/commit/97e4ef946349f3635a68c033e3c5c2ba19209bfe))

## [0.4.0](https://github.com/ponomarenko/ctxmedic/compare/v0.3.3...v0.4.0) (2026-11-23)


### Features

* **finops:** flag models priced with the fallback rate ([#59](https://github.com/ponomarenko/ctxmedic/issues/59)) ([8b4c627](https://github.com/ponomarenko/ctxmedic/commit/8b4c62774c4bff00d64f49b874e7207bdd50c5d4))

## [0.3.3](https://github.com/ponomarenko/ctxmedic/compare/v0.3.2...v0.3.3) (2026-11-23)


### Continuous Integration

* open release PRs with a GitHub App token so CI runs on them ([#56](https://github.com/ponomarenko/ctxmedic/issues/56)) ([1d6737b](https://github.com/ponomarenko/ctxmedic/commit/1d6737b77765eac9663a29d219c31e344c044176))
* read the release App client ID from secrets ([#57](https://github.com/ponomarenko/ctxmedic/issues/57)) ([f808356](https://github.com/ponomarenko/ctxmedic/commit/f808356659c6a7cbe74863554dead18cde6b8715))

## [0.3.2](https://github.com/ponomarenko/ctxmedic/compare/v0.3.1...v0.3.2) (2026-11-23)


### Bug Fixes

* **action:** shorten description to fit the Marketplace limit ([#54](https://github.com/ponomarenko/ctxmedic/issues/54)) ([3178953](https://github.com/ponomarenko/ctxmedic/commit/3178953c139054a7d675de548d6fdd454a88023f))

## [0.3.1](https://github.com/ponomarenko/ctxmedic/compare/v0.3.0...v0.3.1) (2026-11-22)


### Bug Fixes

* drop the Anthropic SDK and document what ctxmedic reads ([#52](https://github.com/ponomarenko/ctxmedic/issues/52)) ([7eb3859](https://github.com/ponomarenko/ctxmedic/commit/7eb3859b7b5585ecde2f71b24c49487b140b8d31))

## [0.3.0](https://github.com/ponomarenko/ctxmedic/compare/v0.2.4...v0.3.0) (2026-11-22)


### Features

* **core:** ESLint-style rule configuration ([#50](https://github.com/ponomarenko/ctxmedic/issues/50)) ([a6a564b](https://github.com/ponomarenko/ctxmedic/commit/a6a564bea599d3945a7bd13ac0420a0dfe2bcc34))

## [0.2.4](https://github.com/ponomarenko/ctxmedic/compare/v0.2.3...v0.2.4) (2026-11-22)


### Bug Fixes

* linear-time secret scan and escaped Action summary cells ([#48](https://github.com/ponomarenko/ctxmedic/issues/48)) ([ab1d16e](https://github.com/ponomarenko/ctxmedic/commit/ab1d16e136e87a7dc3ccfcc0e059b81a40260928))

## [0.2.3](https://github.com/ponomarenko/ctxmedic/compare/v0.2.2...v0.2.3) (2026-11-22)


### Continuous Integration

* pin the supply chain and add OpenSSF Scorecard ([#45](https://github.com/ponomarenko/ctxmedic/issues/45)) ([3303c5d](https://github.com/ponomarenko/ctxmedic/commit/3303c5d314c86874c12feeae12bc3c85ab979148))
* scope release token permissions and patch esbuild ([#47](https://github.com/ponomarenko/ctxmedic/issues/47)) ([48b54ab](https://github.com/ponomarenko/ctxmedic/commit/48b54ab659ff0831f621b9f90860fd80fb26798d))

## [0.2.2](https://github.com/ponomarenko/ctxmedic/compare/v0.2.1...v0.2.2) (2026-11-22)


### Build System

* Bump @anthropic-ai/sdk from 0.70.1 to 1.11.0 ([#36](https://github.com/ponomarenko/ctxmedic/issues/36)) ([fa21984](https://github.com/ponomarenko/ctxmedic/commit/fa21984dbac8aa25a1619c393dafed481461de60))

## [0.2.1](https://github.com/ponomarenko/ctxmedic/compare/v0.2.0...v0.2.1) (2026-11-22)


### Bug Fixes

* **deps:** upgrade zod to 4 ([#43](https://github.com/ponomarenko/ctxmedic/issues/43)) ([b4eefb3](https://github.com/ponomarenko/ctxmedic/commit/b4eefb3f2c635f719641d2837a459fee4b19ab8a))


### Documentation

* pin the GitHub Action to v0 in the README ([#42](https://github.com/ponomarenko/ctxmedic/issues/42)) ([088fa65](https://github.com/ponomarenko/ctxmedic/commit/088fa654e6cd49b35e3698814bbc2d14f40cfdb3))


### Continuous Integration

* fix the major tag step and allow re-publishing a release ([#40](https://github.com/ponomarenko/ctxmedic/issues/40)) ([1110feb](https://github.com/ponomarenko/ctxmedic/commit/1110febf6e69624c8512aaf8bafb32e90020c261))


### Build System

* Bump vite from 6.4.6 to 8.3.8 ([#38](https://github.com/ponomarenko/ctxmedic/issues/38)) ([06396bc](https://github.com/ponomarenko/ctxmedic/commit/06396bc19bd3ffe793d9dd11a7409806ebef04ee))
* Bump vitest from 2.1.9 to 4.1.11 ([#39](https://github.com/ponomarenko/ctxmedic/issues/39)) ([33787ae](https://github.com/ponomarenko/ctxmedic/commit/33787aeceffaaf72ac02f26a0dd6b67808d63d7c))

## [0.2.0](https://github.com/ponomarenko/ctxmedic/compare/v0.1.0...v0.2.0) (2026-11-22)


### Features

* add a GitHub Action CI gate ([#21](https://github.com/ponomarenko/ctxmedic/issues/21)) ([eef5376](https://github.com/ponomarenko/ctxmedic/commit/eef5376219c9b55587b25734de39cdae84327ab8)), closes [#12](https://github.com/ponomarenko/ctxmedic/issues/12)
* add ctxmedic restore to undo fixes from backups ([#19](https://github.com/ponomarenko/ctxmedic/issues/19)) ([34c14df](https://github.com/ponomarenko/ctxmedic/commit/34c14df7a39e029f90f602a8e9bf309523d6097c)), closes [#4](https://github.com/ponomarenko/ctxmedic/issues/4)
* measure real MCP schema sizes for FIN_UNUSED_MCP ([#22](https://github.com/ponomarenko/ctxmedic/issues/22)) ([88a2314](https://github.com/ponomarenko/ctxmedic/commit/88a23146e6096d5aa8a965f782ac1f552cfc7b3c)), closes [#5](https://github.com/ponomarenko/ctxmedic/issues/5)


### Bug Fixes

* compare history only between visits with the same scan options ([#20](https://github.com/ponomarenko/ctxmedic/issues/20)) ([7ddd1ca](https://github.com/ponomarenko/ctxmedic/commit/7ddd1cac456dc451b155eca61fdb97781f987a7c)), closes [#7](https://github.com/ponomarenko/ctxmedic/issues/7)


### Tests

* cover the CLI and the local API server ([#18](https://github.com/ponomarenko/ctxmedic/issues/18)) ([9c84692](https://github.com/ponomarenko/ctxmedic/commit/9c84692aef623fb08e55c974bd069f08e330b545)), closes [#8](https://github.com/ponomarenko/ctxmedic/issues/8)


### Continuous Integration

* Bump actions/checkout from 4 to 7 ([#26](https://github.com/ponomarenko/ctxmedic/issues/26)) ([d51c237](https://github.com/ponomarenko/ctxmedic/commit/d51c237604879ffc96c89856a46975eb8c911446))
* Bump actions/setup-node from 4 to 7 ([#27](https://github.com/ponomarenko/ctxmedic/issues/27)) ([637e3a3](https://github.com/ponomarenko/ctxmedic/commit/637e3a32b7a2875ffc642c4d7a85c00dd395a7ab))
* Bump googleapis/release-please-action from 4 to 5 ([#29](https://github.com/ponomarenko/ctxmedic/issues/29)) ([4cc3c6c](https://github.com/ponomarenko/ctxmedic/commit/4cc3c6c84a56701a8008a4c15c0e59b91ab54056))
* Bump pnpm/action-setup from 4 to 6 ([#28](https://github.com/ponomarenko/ctxmedic/issues/28)) ([ed7c47d](https://github.com/ponomarenko/ctxmedic/commit/ed7c47dd47e86d37293da8da2852fc2f8db7c663))
* fix the release pipeline and improve repo metadata ([#25](https://github.com/ponomarenko/ctxmedic/issues/25)) ([2375a5c](https://github.com/ponomarenko/ctxmedic/commit/2375a5c6c768df63af8e883a27b8670e0354befd))
* group only minor and patch Dependabot updates ([#33](https://github.com/ponomarenko/ctxmedic/issues/33)) ([184570b](https://github.com/ponomarenko/ctxmedic/commit/184570b32dd4d952631f04d3b59593d79046e683))
* run release-please from the repo root ([#30](https://github.com/ponomarenko/ctxmedic/issues/30)) ([c31d844](https://github.com/ponomarenko/ctxmedic/commit/c31d8440b627a6b47f3b217ef69dd93a69d33f2a))


### Build System

* **deps:** Bump @hono/node-server from 1.19.19 to 2.1.6 ([#23](https://github.com/ponomarenko/ctxmedic/issues/23)) ([bfb4eea](https://github.com/ponomarenko/ctxmedic/commit/bfb4eea242ede6b2fef8a5ff1fc159bf240eb0ea))

## 0.1.0 — 2026-11-22

First public version.

- `checkup`, `treat`, `savings`, `consult`, `history`, `ui` commands.
- 7 config rules and 4 FinOps detectors for Claude Code, Cursor, Windsurf, Codex CLI, OpenCode, GitHub Copilot and Cline.
- Clinical cards, Health Score, visit history. English output; message catalogs ready for more languages.
- Safe FixEngine with backups and git checks.
- Local Web UI (dashboard, diagnoses, FinOps, config graph).
