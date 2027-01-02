# Changelog

## [0.4.2](https://github.com/amoshydra/oktoso/compare/v0.4.1...v0.4.2) (2027-01-02)


### Features

* **chat:** review turn retry before it runs ([9606c3f](https://github.com/amoshydra/oktoso/commit/9606c3f2aabdee98278cee34f8465f29fe22851f))
* **g2:** add full-screen image viewer with fit-width panning ([586a29b](https://github.com/amoshydra/oktoso/commit/586a29b26fb5b86f7f6538c5fb0516c901d7bf71))
* **g2:** add generic session section filter ([6f0eae2](https://github.com/amoshydra/oktoso/commit/6f0eae21e71ddb21f6a93324d2258336d6226094))
* **g2:** align image viewer labels and read state ([bdc7cd9](https://github.com/amoshydra/oktoso/commit/bdc7cd9c996baa2a0f5ea52a20325624ec751e81))
* **g2:** project glass transcript on the hub ([7d42c0d](https://github.com/amoshydra/oktoso/commit/7d42c0d6fb202dcee43b404672340ae14e19add8))
* **search:** add index backfill and bounded deep search ([0e9e821](https://github.com/amoshydra/oktoso/commit/0e9e8214ae3605e828db7666b20074416d8cbd59))
* **speech:** fall back to script-split Kokoro chunks ([a84ce61](https://github.com/amoshydra/oktoso/commit/a84ce61dc16cfff5d07117e7818880c3a5fe24b7))
* **web:** add attachment upload progress, previews, and bounded images ([a13c24f](https://github.com/amoshydra/oktoso/commit/a13c24f2cf0e59f25286baa573709a258a23221c))
* **web:** open file previews in new tabs from mentions and pickers ([679a082](https://github.com/amoshydra/oktoso/commit/679a082703b01514c5607ed4b107036b29b317f1))
* **web:** polish questions, modal Back handling, and activity image navigation ([a49921a](https://github.com/amoshydra/oktoso/commit/a49921a7d9927fa24c4f10dff8ce090683e5e18a))
* **web:** render synthetic notices in transcripts ([7925901](https://github.com/amoshydra/oktoso/commit/7925901bbd2909167248048a00f71bfb4afd0a93))
* **web:** resolve short file mentions with search fallback ([3568c21](https://github.com/amoshydra/oktoso/commit/3568c211a2087f0481c41ff84e321e403fcbb9a5))
* **web:** return queued message to composer with undo ([9d57bcf](https://github.com/amoshydra/oktoso/commit/9d57bcf154f8cd9d1f94a277b6c7e3feca0e31fd))


### Bug Fixes

* **chat:** keep activity parts after streaming completion ([0929574](https://github.com/amoshydra/oktoso/commit/09295749b19b3a0c5b239368b1e5660ee19ed8c1))
* **files:** follow symlink paths and raise media cap ([f25a7be](https://github.com/amoshydra/oktoso/commit/f25a7be061329d65282a662d73450c5c9d9d2e8d))
* **g2:** align read-aloud indexes with chat rows ([ec2d03a](https://github.com/amoshydra/oktoso/commit/ec2d03a21273d9d177af5e576b97996b49d4fbcf))
* **g2:** compact Hermes tool output and show synthetic notices ([1462cfc](https://github.com/amoshydra/oktoso/commit/1462cfc6a732cdf312231e4f3a6c176698435c24))
* **g2:** harden glass transcript projection ([1519ef6](https://github.com/amoshydra/oktoso/commit/1519ef69ab880a740c45f9e7d668dd07569aac2f))
* **g2:** page past long activity tails for readable chat ([0714be2](https://github.com/amoshydra/oktoso/commit/0714be279db50f656cefb9b50dfd1f0025b54aee))
* **g2:** show feedback when read-aloud has no reply ([b6db1e2](https://github.com/amoshydra/oktoso/commit/b6db1e2dfd37074f8ac1f5985adcdaab67109b58))
* **hub:** bound background writes and sequence durability ([42e25fb](https://github.com/amoshydra/oktoso/commit/42e25fbf33a08bdbc4b9110b99e14dc7c9eba9ff))
* **hub:** coalesce event sequence persistence ([cfc494a](https://github.com/amoshydra/oktoso/commit/cfc494ace676fcbf70b12a26fc06e8bd119b58c6))
* **hub:** propagate abort and skip cache writes in glass scans ([e986c65](https://github.com/amoshydra/oktoso/commit/e986c6579d14b42f2c5f76adb7943f4c7e16ad0e))
* **relay:** start a turn for expected automatic replies ([f14df9a](https://github.com/amoshydra/oktoso/commit/f14df9ab2a067b8ee45c41df29986e54f3fd72c0))
* **speech:** route numeric phrases before CJK text to CJK voice ([962846b](https://github.com/amoshydra/oktoso/commit/962846b28e55ddd1100d3ac08c6b17dfbc953e27))
* **speech:** stop runaway spoken-version formatter loops ([2d9aade](https://github.com/amoshydra/oktoso/commit/2d9aade11bccb0198c947f60299a03e5eafba359))
* **web:** keep mobile bottom nav height above safe area ([54d5577](https://github.com/amoshydra/oktoso/commit/54d5577ae849b9137df1087c445b226b24da73c1))
* **web:** keep transcript frame fixed when opening a step ([02c6504](https://github.com/amoshydra/oktoso/commit/02c65047ede2745654bb62e5628e43486476d27f))
* **web:** make new-tab file previews standalone ([a4fc3f3](https://github.com/amoshydra/oktoso/commit/a4fc3f365e931806f9ee5aa84b8e9b21f3a177e8))
* **web:** mark cached sessions read and answer pending questions ([9390edc](https://github.com/amoshydra/oktoso/commit/9390edc2930dfa23ea4425c582fc988481ef0956))
* **web:** redirect standalone file resolver to preview ticket ([5da715f](https://github.com/amoshydra/oktoso/commit/5da715f323322ff51dad3d0846cebede275548b2))
* **web:** show pending steer until provider delivers it ([4ab546b](https://github.com/amoshydra/oktoso/commit/4ab546bff0995adb514f6916219a952345db3e95))
* **web:** show pending steered messages across reloads ([668a6a0](https://github.com/amoshydra/oktoso/commit/668a6a0f5fd2b9d8837492a480f5cbcef345474b))
* **web:** show the calendar date in session chat ([c62b4a4](https://github.com/amoshydra/oktoso/commit/c62b4a492262f9195a5b9a8bb44b6cd831a5e535))
* **web:** tick running shell durations ([92b2e0f](https://github.com/amoshydra/oktoso/commit/92b2e0ff95c55f7fa3b48880496ce826bfeba6dc))


### Performance Improvements

* **read-aloud:** roll native streams per formatter segment ([f5de034](https://github.com/amoshydra/oktoso/commit/f5de034b83788eb74b6586993a7d26aa868b3713))
* **web:** cache file resolution and filter large pickers ([1bb9dd6](https://github.com/amoshydra/oktoso/commit/1bb9dd6d1e38526beae1bf133d72fb7943d79e53))

## [0.4.1](https://github.com/amoshydra/oktoso/compare/v0.4.0...v0.4.1) (2026-12-25)


### Features

* **relay:** approve relays across glass, web, and phone ([c3c7585](https://github.com/amoshydra/oktoso/commit/c3c7585f851c3cf70061559255bda9a600026243))
* **settings:** mirror assistant speech controls across clients ([0d1f1b1](https://github.com/amoshydra/oktoso/commit/0d1f1b1583b26aac76c4bf3fee70caa1267be3d1))
* **web:** load voice output models from a dropdown ([b04f932](https://github.com/amoshydra/oktoso/commit/b04f93234956a96c9c1f0e5a8944a20f35308e74))


### Bug Fixes

* **opencode:** stream v2 text, reasoning, and final snapshots ([e5cf543](https://github.com/amoshydra/oktoso/commit/e5cf543b2b7ee77e62db5e5af2e907a4d92d4258))
* **providers:** keep disabled providers out of health checks ([40619a7](https://github.com/amoshydra/oktoso/commit/40619a74d1aabd515aee40bf57b08c431845b932))
* **sessions:** show archived tags in folder rows ([0d07b72](https://github.com/amoshydra/oktoso/commit/0d07b724ab505d5e810e9873df8d79cf1c14fa81))


### Performance Improvements

* **web:** block-render streamed markdown ([526580f](https://github.com/amoshydra/oktoso/commit/526580fcc1af0511c8336fb5b1400eb1ced6ae90))

## [0.4.0](https://github.com/amoshydra/oktoso/compare/v0.3.5...v0.4.0) (2026-12-22)


### Features

* **chat:** add a session artifacts panel ([45e622a](https://github.com/amoshydra/oktoso/commit/45e622a00c4223c2c01f0e72d9d1ac35334f23e8))
* **chat:** merge Details and Artifacts into one Inspector ([e35cf01](https://github.com/amoshydra/oktoso/commit/e35cf015e26978c1a8b7f32f7c6eafa69abb5046))
* **chat:** replace the read-only composer with a compact note ([2f9445f](https://github.com/amoshydra/oktoso/commit/2f9445f03e6dd73f647216493d11003183ebd127))
* **chat:** show how full the context window is ([d545609](https://github.com/amoshydra/oktoso/commit/d5456095e85cb4f560ec7e91f11736862ebbcc09))
* **chat:** show image thumbnails in agent activity ([9bca082](https://github.com/amoshydra/oktoso/commit/9bca082848e9c0c7a370fe2724557f56dec025c7))
* **g2:** integrate Plugin Loader and foreground lifecycle ([b62006c](https://github.com/amoshydra/oktoso/commit/b62006c03e794a1b0bb168de96ac551a59b59693))
* **g2:** raise rapid scroll acceleration cap to eight lines ([a8e76de](https://github.com/amoshydra/oktoso/commit/a8e76dec03109f697e03ca505bd68d88fa7f3d2e))
* **g2:** render transcript images in chat overlay ([8bb6456](https://github.com/amoshydra/oktoso/commit/8bb6456fb78a175076cd6f066cac98e0c3b00674))
* **handoffs:** surface automatic reply state and settings ([1d23654](https://github.com/amoshydra/oktoso/commit/1d236540a5df9dbef447741f3f8d26923580710e))
* **media:** serve large transcript images from the hub media store ([e404006](https://github.com/amoshydra/oktoso/commit/e404006bbd0a45ff36e3315f48a1820a332ff85f))
* **prototypes:** add revamp design concept prototypes ([7bf5eaa](https://github.com/amoshydra/oktoso/commit/7bf5eaa51b768fc3be8379d38a5c618023f729e4))
* **sessions:** hold lists and show relevant folder previews ([134369b](https://github.com/amoshydra/oktoso/commit/134369bd19b6ea329fb0c5c95b9d5541341be7b8))
* **sessions:** mark parents running through subagents ([4cfe7b9](https://github.com/amoshydra/oktoso/commit/4cfe7b9b824bf9b6e35bc288104eaef1c36e0e1f))
* **sessions:** question-mark blocking prompts and ship the folder sidebar ([b2449ef](https://github.com/amoshydra/oktoso/commit/b2449ef87c6545794902f9a3db4b1e1e7f712ea6))
* **settings:** reorganize sections and split reply surfaces ([2fa533d](https://github.com/amoshydra/oktoso/commit/2fa533ddd1e5ac2837324a668be12cdb676c3b6a))
* **speech:** require dedicated spoken rewrite model ([a6a361c](https://github.com/amoshydra/oktoso/commit/a6a361c4ae2092ee436cf35ec45f1d7a35894cfd))
* **speech:** stream read-aloud and add voice controls ([5a1f67f](https://github.com/amoshydra/oktoso/commit/5a1f67f265c8324a64d9ffe4b44e5bccf57b1dae))
* **ui:** add Flight Deck, Broadside, and Prism design themes ([23e3496](https://github.com/amoshydra/oktoso/commit/23e34960956984bc9966e0555590f1f71f0045b8))
* **ui:** lead the overview with live work and give providers row state ([488bcaf](https://github.com/amoshydra/oktoso/commit/488bcaffd289499e1cbbad55409135c83794ece6))
* **ui:** move connection status to sidebar and overview ([886127d](https://github.com/amoshydra/oktoso/commit/886127d0a41e1175f2d0701c7d70ae9fbd9c651a))
* **ui:** use select menus for model and voice pickers ([cb2ee96](https://github.com/amoshydra/oktoso/commit/cb2ee96cb73bcaad5a38ca9117003dd54faeecb0))
* **web,providers:** keep model selection available during runs ([e0a2b1f](https://github.com/amoshydra/oktoso/commit/e0a2b1f37ebb4ea8a9da593ea88b8c8a66f0f994))
* **web:** hold the chat sidebar while the pointer is inside ([7649c49](https://github.com/amoshydra/oktoso/commit/7649c49a8c488d52c12a43bc5e40131493f92fbc))


### Bug Fixes

* **chat:** harden single-door Inspector state and history ([6254db5](https://github.com/amoshydra/oktoso/commit/6254db52203bb31781ec12a94845fb604e46f7d8))
* **chat:** keep paired relay wrappers in one block ([b1f58b3](https://github.com/amoshydra/oktoso/commit/b1f58b31d25bcf3958b4fccc785527fb3b193921))
* **chat:** lazy-load artifact thumbnails and bottom-page batches ([31545a8](https://github.com/amoshydra/oktoso/commit/31545a8d8a4a82b49e8192055f4e88d974dd1f38))
* **chat:** only treat block-level wrappers as envelopes ([c470120](https://github.com/amoshydra/oktoso/commit/c4701206176364a4f169ca0d2ebde0c5dd4739a2))
* **chat:** preview linked session files instead of downloading ([7f93e84](https://github.com/amoshydra/oktoso/commit/7f93e84b3a40e8d2c196472bfc443ac8a4f0d900))
* **chat:** render markdown while a message is still open ([0a7e0b6](https://github.com/amoshydra/oktoso/commit/0a7e0b67ea00d4bdd61ef12defdba81827b244ea))
* **chat:** restore keyed scroll anchors and cap loaded history ([6e2c0e7](https://github.com/amoshydra/oktoso/commit/6e2c0e7c47a1ce22bdec18cb6154cd235585eedb))
* **chat:** switch artifact gallery images with arrow keys ([41296c2](https://github.com/amoshydra/oktoso/commit/41296c26a2a0d8e9ecf819882f42caf96a674fd9))
* **files:** let HTML previews load their own same-origin assets ([77e65fc](https://github.com/amoshydra/oktoso/commit/77e65fc360aecda2f1ac066fca694a5da0dcad0f))
* **transcript:** rebase cached transcripts on fresh provider page ([d802de4](https://github.com/amoshydra/oktoso/commit/d802de471bebc8c2a69c01271d0702cf7024b2e8))
* **web:** align the blocking prompt question mark on coarse pointers ([ad55f5e](https://github.com/amoshydra/oktoso/commit/ad55f5e403b174b4ab60620f96d25a79fb80a13b))


### Performance Improvements

* **chat:** derive transcript steps and artifacts on demand ([543b506](https://github.com/amoshydra/oktoso/commit/543b50671ffe1befb08b1fc02c461d4f1f9565ac))
* **chat:** stabilize artifacts and use native modal dialogs ([2573801](https://github.com/amoshydra/oktoso/commit/2573801a81bdf5c7cf2a5f231153be27133c205e))
* **chat:** window transcript rows and isolate keystrokes ([306739d](https://github.com/amoshydra/oktoso/commit/306739d02018adf7d5e39bf562f3b1402d4bf51a))
* **client:** pause idle streams and batch cursor writes ([790ffd0](https://github.com/amoshydra/oktoso/commit/790ffd06fc9581811a4d640ef3458372f1ba5279))
* **network:** cut satellite bandwidth and add pair TUI ([3c76141](https://github.com/amoshydra/oktoso/commit/3c76141d46ec408e05da74b9947009121ed7463a))
* **web:** drive live views from event tips, not the event array ([89c8ab6](https://github.com/amoshydra/oktoso/commit/89c8ab689f9c111a142ad99291a4bc5d59bc483a))
* **web:** keep composer keystrokes off the transcript ([b9c00c5](https://github.com/amoshydra/oktoso/commit/b9c00c586fb037eb0d6d0b01bdc943f1933d67f3))
* **web:** scale transcript updates with what changed ([cd2a726](https://github.com/amoshydra/oktoso/commit/cd2a726ad84cd5f61dd04185d7bc661014505a03))


### Miscellaneous Chores

* release 0.4.0 ([5897657](https://github.com/amoshydra/oktoso/commit/58976579873d9bef7cfc7377db7afa0bdd9f12f4))

## [0.3.5](https://github.com/amoshydra/oktoso/compare/v0.3.4...v0.3.5) (2026-12-12)


### Features

* **chat:** add manual context compaction ([c441514](https://github.com/amoshydra/oktoso/commit/c44151428245af0b6b3b5dd71debb3f3ef92a7a3))
* **chat:** recover sessions with a missing workspace ([f16dac3](https://github.com/amoshydra/oktoso/commit/f16dac36ed88681c9d92852a2aada5325fae8b50))
* **chat:** render tool markup safely and add message source ([78339e9](https://github.com/amoshydra/oktoso/commit/78339e95e8d7c6712e162bcac87ec90fc5c282d2))
* **chat:** start a new session from details ([b4f9562](https://github.com/amoshydra/oktoso/commit/b4f956234565dd4c8a6db36ef4f4d3f9f6e3fd39))
* **chat:** tighten the tool-output and code blocks ([986724f](https://github.com/amoshydra/oktoso/commit/986724fe1f92ca58b82c4ac3e8845416664df312))
* **chat:** use an inset surface for detected tool output ([5d36587](https://github.com/amoshydra/oktoso/commit/5d36587609991b9f0afe2b619b0ef36ad41d1735))
* **even-g2:** keep typing on the phone and fix the marker chevron ([7b3dc7a](https://github.com/amoshydra/oktoso/commit/7b3dc7a1d6be4a8ba224a3fbafe25877091f4bb5))
* **even-g2:** make the phone the form and reply surface ([9f5b21a](https://github.com/amoshydra/oktoso/commit/9f5b21a50f8f929ae83266597ffeda949fdcdad0))
* **even-g2:** open error Inbox rows directly and dismiss from the menu ([8efe683](https://github.com/amoshydra/oktoso/commit/8efe6831763fc618fd223239f821431af2a870b4))
* **even-g2:** open unread Inbox rows directly ([5f1207b](https://github.com/amoshydra/oktoso/commit/5f1207b463d0a64efd3621e7fa58f62c6b6aa824))
* **even-g2:** show clipped questions and prefetch answer suggestions ([d28f3f0](https://github.com/amoshydra/oktoso/commit/d28f3f06c5381fcf64f1e77e443c8d294a4fb952))
* **hermes:** add the TUI gateway JSON-RPC client ([01ba71f](https://github.com/amoshydra/oktoso/commit/01ba71f52c9a6f15d3e50fc1535c2d54640f8eb0))
* **providers:** add the adapter SDK and conformance suite ([ed28b79](https://github.com/amoshydra/oktoso/commit/ed28b79f835adaa0caa38c0e7f743c34d7c953a8))
* **providers:** add the Hermes API-server adapter ([d90f832](https://github.com/amoshydra/oktoso/commit/d90f832e6d1f18ce8ccba453b042ef828d3aee5c))
* **providers:** restore Hermes runs and unify message identity ([b273c66](https://github.com/amoshydra/oktoso/commit/b273c66c9094db3eff16ea3470f0b7b08590bc4a))
* **providers:** resume Hermes streams and read clarify prompts ([866d5b0](https://github.com/amoshydra/oktoso/commit/866d5b0020fe38cacd56bce75c5aeed833eff256))
* **sessions:** delete a session at the provider and in the UI ([05acbb6](https://github.com/amoshydra/oktoso/commit/05acbb6638ca8553c0b066b983833ccf2a383110))
* **sessions:** hub-owned archive that hides without deleting ([6f48acc](https://github.com/amoshydra/oktoso/commit/6f48acccfd7efb579548cece46c75595345cc880))
* **sessions:** mark foreign-origin sessions read-only ([a668e6a](https://github.com/amoshydra/oktoso/commit/a668e6a66677dcfdc627a930d1905042e0688dbc))
* **web:** preview payloads and keep incremental views current ([a7a8a80](https://github.com/amoshydra/oktoso/commit/a7a8a8010a8be23e4f4ae9465bc2b10b31c853f0))
* **workspace:** archive missing sessions with a preflight ([f5f988d](https://github.com/amoshydra/oktoso/commit/f5f988da82653df0f2127cd4361ec9a065147155))


### Bug Fixes

* **even-g2:** keep action rows stripped when the cursor moves ([634c57b](https://github.com/amoshydra/oktoso/commit/634c57b1b8d4474aafdc9b1954741ea4af427a73))
* **hermes:** return desc transcript pages newest-first ([ca2a6f7](https://github.com/amoshydra/oktoso/commit/ca2a6f7166edbb0241d95bacca80a1cdceebc35b))
* **hermes:** send execution_generation with canonical approvals ([eb81650](https://github.com/amoshydra/oktoso/commit/eb8165050ba2d7e2510221437db1919d85d18c12))
* **hermes:** send input on run creation and read structured errors ([467b00e](https://github.com/amoshydra/oktoso/commit/467b00eb763e2627ae59067e3c617c1631ff7dae))
* **hermes:** stream delta-only runs and project their completion ([38bc802](https://github.com/amoshydra/oktoso/commit/38bc802c953b8d5f03c7a155a99993a4d6802ef2))
* **hub:** keep workspace and reply state the same on every read ([dc254b9](https://github.com/amoshydra/oktoso/commit/dc254b9db696121fedb6ba1fb9b0ac30a1ab4145))
* **hub:** keyset session pages, one-page search, and title reindex ([e45ebdc](https://github.com/amoshydra/oktoso/commit/e45ebdce398de853bc4306aa80024be0c7b4a1dc))
* **hub:** make attention ids stable and acknowledge by revision ([3b35d9a](https://github.com/amoshydra/oktoso/commit/3b35d9af8fc8e8802daef1fe295e68f24a5bd991))
* **hub:** publish archive changes and prune hub-owned session state ([ba6a7b1](https://github.com/amoshydra/oktoso/commit/ba6a7b14bb4f68776303734b3775855ecc35a409))
* **openwebui:** derive one session shape for list and detail ([babe9d8](https://github.com/amoshydra/oktoso/commit/babe9d8886c77450c7cbab34d0ccacfe8225283f))
* **providers:** reconcile Hermes prompts from pending controls ([b42b12c](https://github.com/amoshydra/oktoso/commit/b42b12c33bb0b6c05c53cdf0ced7ba72a2c5aec8))
* **ui:** gate the new-session directory by provider capability ([b09a7da](https://github.com/amoshydra/oktoso/commit/b09a7dadd25064d1fdd81e1cde3189b946b12ea3))
* **workspace:** avoid stale worktree move destinations ([7072513](https://github.com/amoshydra/oktoso/commit/7072513a92d5565c80f772489a6a0bf610cdf443))

## [0.3.4](https://github.com/amoshydra/oktoso/compare/v0.3.3...v0.3.4) (2026-12-08)


### Bug Fixes

* **opencode:** render background shells from live records and results ([45fc168](https://github.com/amoshydra/oktoso/commit/45fc1689fc0bc915b76972bd4f72e345d5cc7f8f))

## [0.3.3](https://github.com/amoshydra/oktoso/compare/v0.3.2...v0.3.3) (2026-12-06)


### Features

* **composer:** add inline relay and session references ([e9bf02d](https://github.com/amoshydra/oktoso/commit/e9bf02d917c2ff67af2b10b0f5aef7e86102e21c))
* **sessions:** add folder sidebar and session overview rail ([21bcf2b](https://github.com/amoshydra/oktoso/commit/21bcf2b459eceb80454432cd45769d7c51402656))


### Bug Fixes

* **composer:** keep the full list when reopening a complete target ([c62be44](https://github.com/amoshydra/oktoso/commit/c62be44e2879ced29ed0af03f6f80ed28abf24ce))
* **relay:** float the picker and close it on a bare command ([1a9457f](https://github.com/amoshydra/oktoso/commit/1a9457fc370d59b9fe66ae6534e13437d4b0409e))
* **relay:** keep the body and validate the target ([ccca4d0](https://github.com/amoshydra/oktoso/commit/ccca4d0920a5bdc14cfb65ad6c5cbe179003f372))
* **relay:** make the picker cap keyboard-aware ([357307c](https://github.com/amoshydra/oktoso/commit/357307cb8648b5c6acf1499e37e4bf13f2561201))
* **relay:** scan for proposals on turn completion ([f67060b](https://github.com/amoshydra/oktoso/commit/f67060ba35c0e53f26059c58e9510de4de553412))

## [0.3.2](https://github.com/amoshydra/oktoso/compare/v0.3.1...v0.3.2) (2026-12-05)


### Features

* **chat:** add live work status line and shell stop ([94db166](https://github.com/amoshydra/oktoso/commit/94db1665de973cd54c9a443d319d8cb645e9cdc3))
* **composer:** keep only Attach inline ([9d72c7a](https://github.com/amoshydra/oktoso/commit/9d72c7a87d5ef18257e9a2637802b69e5c00ecfc))
* **composer:** move relay into the overflow menu ([96894c9](https://github.com/amoshydra/oktoso/commit/96894c9ca2d032d2a94b7244f710559362d4da86))


### Bug Fixes

* **chat:** keep full output dialog usable and live ([6f5ada5](https://github.com/amoshydra/oktoso/commit/6f5ada5a8a7dadb66fde191a9067c28fb4f472dc))

## [0.3.1](https://github.com/amoshydra/oktoso/compare/v0.3.0...v0.3.1) (2026-12-01)


### Features

* **assistant:** create sessions from the overview ([3267877](https://github.com/amoshydra/oktoso/commit/3267877110faaafb142294f94458ebc8019dc5c2))
* **g2:** mirror the glasses menu in the phone preview ([f4e07b9](https://github.com/amoshydra/oktoso/commit/f4e07b9237a9a7c4a338c4e63245ca4ab41ae265))
* **g2:** read aloud from the visible position ([c358e95](https://github.com/amoshydra/oktoso/commit/c358e95366ca6cb914fd61220d3d82641dca74c3))
* **g2:** retry formatting from the reading menu ([353ec91](https://github.com/amoshydra/oktoso/commit/353ec9185c51a2432a1e86f5277a8d19f4029679))
* **g2:** stream formatter segments into phone playback ([c86701f](https://github.com/amoshydra/oktoso/commit/c86701f3417165208973e29f2e4253edd8e8c616))
* **handoff-audit:** keep a versioned context report ([031f7b1](https://github.com/amoshydra/oktoso/commit/031f7b1010d5e92db711457e061127d94fd2a3f6))
* **handoffs:** capture in-band Handoff-Reply blocks without MCP ([ffbfdf5](https://github.com/amoshydra/oktoso/commit/ffbfdf5a3bfb7d8613a86fd35e3c2a65050ff0c3))
* **handoffs:** identify agent senders in delivered messages ([4f57d8f](https://github.com/amoshydra/oktoso/commit/4f57d8f2c16ef103ae29e3eae60b6594668ccc87))
* **relay:** add composer relay and in-band relay protocol ([7a89c87](https://github.com/amoshydra/oktoso/commit/7a89c8787cec734228265e1c5edc58f3e89d0889))
* **relay:** add short codes and visible capture failures ([a16c4fa](https://github.com/amoshydra/oktoso/commit/a16c4fa8081c82bb2c321bf981601e5a948d9158))
* **relay:** autocomplete the relay session argument ([59699cb](https://github.com/amoshydra/oktoso/commit/59699cb26b5fc26559ae82b08dd2b573c2e3696d))
* **relay:** make reply expectations part of the message ([8343eb7](https://github.com/amoshydra/oktoso/commit/8343eb738f62d45d097eb796534482f27b0c2722))
* **reply:** keep the likely question on the first page ([f8f2bd1](https://github.com/amoshydra/oktoso/commit/f8f2bd16bed6e58c3f0a95dcf4fd91ccb5b28151))
* **shells:** show running provider shells in session chat ([c0540c3](https://github.com/amoshydra/oktoso/commit/c0540c3d18d76b092a26041f5d8c39f0ded018cd))
* **shells:** track provider shells on the overview ([7560aa6](https://github.com/amoshydra/oktoso/commit/7560aa6e6a025a660ade13668a9fb21ae92531b9))
* **speech:** add an audible buffering pulse ([ff0149f](https://github.com/amoshydra/oktoso/commit/ff0149f4d92e589016c5314e33e18c0ec3af65c8))
* **speech:** add summary modes and spoken-text preview ([ea09d34](https://github.com/amoshydra/oktoso/commit/ea09d3467f3cc8cc9a56aead7fba337b55fe9b9f))
* **speech:** cache prepared text and synthesized chunks ([28c4b69](https://github.com/amoshydra/oktoso/commit/28c4b6923ab8d017e88e44e30536a7f321103632))
* **speech:** cache read-aloud and summarize the full reply ([c1103c3](https://github.com/amoshydra/oktoso/commit/c1103c308229684a163896ec75029503b4acee3f))
* **speech:** cap the first audio chunk at 350 characters ([70a7a73](https://github.com/amoshydra/oktoso/commit/70a7a73ca81927a764aa2fc75b0ad777295f8701))
* **speech:** cover initial loading with the cue and preview ([1849af9](https://github.com/amoshydra/oktoso/commit/1849af907e569d434d52bd722fc186131b8e976f))
* **speech:** discover voices and preview them in settings ([94bd8f8](https://github.com/amoshydra/oktoso/commit/94bd8f8d6b655233bc82926a27f7b6702b8d73be))
* **speech:** keep read-aloud playing across the app ([a99d254](https://github.com/amoshydra/oktoso/commit/a99d25420cab6ef38db351ef1fc429767ad4c529))
* **speech:** preserve detail in the spoken version ([1d673d6](https://github.com/amoshydra/oktoso/commit/1d673d62374a1f305389db82fa6150a1256ffaa1))
* **speech:** read assistant replies aloud through the hub ([47abdaf](https://github.com/amoshydra/oktoso/commit/47abdafd854f1c7b93199f77bcbd986c8f5ed89a))
* **speech:** retry formatting after a fallback ([36f86fb](https://github.com/amoshydra/oktoso/commit/36f86fb0390a43aa254551ba29a24315d5816560))
* **speech:** start on the first clause and collapse the player preview ([118ccc2](https://github.com/amoshydra/oktoso/commit/118ccc2486075937032e772931ae7da73512504e))
* **speech:** stream formatter segments into TTS ([c548b48](https://github.com/amoshydra/oktoso/commit/c548b482e4c52c91f4d3bfdf09be0a90eac6aab8))
* **speech:** stream segmented TTS progressively ([c37dd00](https://github.com/amoshydra/oktoso/commit/c37dd00798af523e4d244ad8d62ff61472325260))


### Bug Fixes

* **relay:** recover in-band replies from transcripts ([19900d0](https://github.com/amoshydra/oktoso/commit/19900d00fec9417a56f78c6a53c6170a30820b24))
* **relay:** show the reply indicator on every sent turn ([faef913](https://github.com/amoshydra/oktoso/commit/faef913e5911e927d23948ff12156d1a4bac5e25))
* **shells:** allow paired device profiles to read shells ([859a885](https://github.com/amoshydra/oktoso/commit/859a885944c2c84f0e0fb38a6ac79a1a31bb2a9d))
* **speech:** keep streamed chunks short enough to prefetch ([996d0c6](https://github.com/amoshydra/oktoso/commit/996d0c6fafc738909d7412ff02d5411376e91324))
* **speech:** prompt the formatter at 7,500 characters ([999bbe4](https://github.com/amoshydra/oktoso/commit/999bbe48f9af709ac68f07fb7e88f086286769e6))
* **speech:** raise the loading cue to speech level ([5a0f2ea](https://github.com/amoshydra/oktoso/commit/5a0f2ea610a1645c94f18c3b92bde6b3947c86f2))
* **speech:** state the 7,800-character formatter limit as a hard cap ([1ee9abc](https://github.com/amoshydra/oktoso/commit/1ee9abc93507d327b4740e178990fcfd387fdc95))
* **speech:** stop playback when signing out ([3c8eac2](https://github.com/amoshydra/oktoso/commit/3c8eac29b55f99141d5d09f0d5638004d9076585))
* **speech:** target 7,000 characters before the 8,000 hard cap ([834365a](https://github.com/amoshydra/oktoso/commit/834365a65d6969615e8b554de1e263aebca7bd95))


### Performance Improvements

* **speech:** cap the flushed first segment at a clause boundary ([c44d480](https://github.com/amoshydra/oktoso/commit/c44d4802d5ac206e6e65031890e29454bae4e206))
* **speech:** tune the streamed first segment to a clause boundary ([8913768](https://github.com/amoshydra/oktoso/commit/89137686bde3e954040c7f9735b8feaa8995b452))

## [0.3.0](https://github.com/amoshydra/oktoso/compare/v0.2.8...v0.3.0) (2026-11-29)


### Features

* **assistant:** add a first-class handoff action ([ad5d18b](https://github.com/amoshydra/oktoso/commit/ad5d18b387c4d56455e1f2cd8f7689c5f033e5e9))
* **assistant:** persist composer and action drafts ([a8e9975](https://github.com/amoshydra/oktoso/commit/a8e9975d72e10306bc475ace72b0296fd967adc9))
* **auth:** add phone and G2 paired session profiles ([8e14511](https://github.com/amoshydra/oktoso/commit/8e145113269ec42011da335c023df0678204d2c5))
* **chat:** copy rendered code blocks ([01082d6](https://github.com/amoshydra/oktoso/commit/01082d6817f0289fcff5f8551befb4d34bf53ca6))
* **chat:** derive file preview roots and artifacts ([552376e](https://github.com/amoshydra/oktoso/commit/552376e1e5b856aaab9dd2c7e43639c2f9ee970e))
* **chat:** render answered questions in the transcript ([1a64f7a](https://github.com/amoshydra/oktoso/commit/1a64f7a2c4dfa11fe8805d7138e58eaa7bc09a46))
* **chat:** resolve inline media through file roots ([dec04ab](https://github.com/amoshydra/oktoso/commit/dec04ab749469a55b6535524d726a9198f6c34b2))
* **even-g2:** add a glasses control panel ([da74998](https://github.com/amoshydra/oktoso/commit/da749980496366d4feef3ad71aa773f01e058072))
* **even-g2:** add choice descriptions and scrollable question/answer reader ([160b4d9](https://github.com/amoshydra/oktoso/commit/160b4d9b5b2f17b8f186861a5a7a0db331450714))
* **even-g2:** add glasses control gestures and list mirror ([c74c0f8](https://github.com/amoshydra/oktoso/commit/c74c0f81b6202865da85e57326740314e6d0a956))
* **even-g2:** mirror the glasses screen in the control panel ([43c3449](https://github.com/amoshydra/oktoso/commit/43c3449191ae7bc50eeda6faf2f1beca91197553))
* **even-g2:** polish the phone bridge ([992bf64](https://github.com/amoshydra/oktoso/commit/992bf64aa545fd7e0610effd943f0184e5c367ce))
* **g2,hub:** let reply suggestions speak naturally and read long text ([69ea7fe](https://github.com/amoshydra/oktoso/commit/69ea7feb9b0803aab08ba4ad537ec8e57ea29cba))
* **handoffs:** add bounded automatic reply policy ([bc5067e](https://github.com/amoshydra/oktoso/commit/bc5067e70cfab935e210f3a35a6b46395d4aef79))
* **handoffs:** add replies and sent message rows ([4caa5b8](https://github.com/amoshydra/oktoso/commit/4caa5b84c3ba8491b1cf5c67c2d885ed7e34b6d0))
* **handoffs:** add reply handles and inbound lookup ([f729000](https://github.com/amoshydra/oktoso/commit/f729000119fb86a7e4abe0416f651b9c005896d9))
* **hub:** add cross-session handoff proposals ([224cf59](https://github.com/amoshydra/oktoso/commit/224cf5961509bd15a40203104122aa85e72e942f))
* **hub:** add user-intent questions to MOMENT ([c1929b1](https://github.com/amoshydra/oktoso/commit/c1929b17eab9e7f63f243afeae92b5a55ddbb4e4))
* **hub:** extract proposal routes into MOMENT ([6bd8328](https://github.com/amoshydra/oktoso/commit/6bd83285cd1ced5d2359474722c6d2270a270ead))
* **hub:** give confirmation moments their caveats and completed work ([325f368](https://github.com/amoshydra/oktoso/commit/325f36806e0374b42972819104ff6300d6437a9b))
* **hub:** ground reply suggestions in choice tradeoffs and tool activity ([24f155d](https://github.com/amoshydra/oktoso/commit/24f155dc6a509a60f47d9382ae07be17ba030d16))
* **hub:** improve handoff provenance and context ([580071a](https://github.com/amoshydra/oktoso/commit/580071a0c91fa605bbb87925c6895e20349da7f2))
* **hub:** make ask the user's likely next question ([8fd0f81](https://github.com/amoshydra/oktoso/commit/8fd0f8105414ad3a4cc650603ed3be296af1004a))
* **hub:** make reply suggestions name the exact entity from activity ([80354d2](https://github.com/amoshydra/oktoso/commit/80354d2e4b441bf1cbbd75fc43c8958607310b24))
* **hub:** measure recommendation_action on frozen real transcripts ([949a786](https://github.com/amoshydra/oktoso/commit/949a786ec478029716c6955554e9cbbcb2e55e69))
* **hub:** queue provider-visible handoff receipts ([304fd4a](https://github.com/amoshydra/oktoso/commit/304fd4a21c9f40469cb697392bbef69cb75d48d9))
* **hub:** show one choice representation in the reply moment ([c182065](https://github.com/amoshydra/oktoso/commit/c182065c23c84305ec88e31f71417fa5a37f1416))
* **mcp:** issue short-lived tokens from the owner assistant ([e6fee51](https://github.com/amoshydra/oktoso/commit/e6fee511cfbe2e6011136fc4acefbc25d64f8af1))
* **mcp:** resolve handoff source and add handoff protocol ([a2f6da4](https://github.com/amoshydra/oktoso/commit/a2f6da4e3b94ae1e64887b73990d8f51980bfd85))
* **providers:** stream Open WebUI completion chunks ([9a7baa4](https://github.com/amoshydra/oktoso/commit/9a7baa4fef48fa4fc6d57345d965fe6634de4360))
* **speech:** add speech text preparation module ([d2105bc](https://github.com/amoshydra/oktoso/commit/d2105bc3f1fa556d1e59a095a5e365ad9d48e90f))
* **undo:** step undo and redo across turns ([49ba91e](https://github.com/amoshydra/oktoso/commit/49ba91e89d2a85ccac75311c6254ab027014b706))
* **web,hub:** edit Open WebUI messages as in-chat branches ([0e97651](https://github.com/amoshydra/oktoso/commit/0e97651c33f39b1c76301507cb5c6f76e1f17fbf))
* **web:** add device-local sound cues ([1adf6fd](https://github.com/amoshydra/oktoso/commit/1adf6fd3f8b1ade1a204baaa81268a8ae2126a64))
* **web:** add stale-while-revalidate route data ([84fac20](https://github.com/amoshydra/oktoso/commit/84fac204a04d0e070d327c7b42e472ff36f8c1dd))
* **web:** add subagent disclosures to lineage ([d17d794](https://github.com/amoshydra/oktoso/commit/d17d7947392b38f96bec1e72d86671a76e75b0f0))
* **web:** balance the composer and make Send a text button ([c158ed7](https://github.com/amoshydra/oktoso/commit/c158ed75be054f4b523700177dca48daa30560bf))
* **web:** cache session transcripts for instant route returns ([6d9f2d7](https://github.com/amoshydra/oktoso/commit/6d9f2d74454d44ef6e7a45b2380f07b349c2848a))
* **web:** collapse the composer to one row with icon actions ([8784400](https://github.com/amoshydra/oktoso/commit/8784400849f92888419a5f14eb4721632010384c))
* **web:** explain handoff cancellations ([eb169c5](https://github.com/amoshydra/oktoso/commit/eb169c57c0f7a7318d553dc1829e330ba4ef8578))
* **web:** give each activity family a distinct hue ([05cf81b](https://github.com/amoshydra/oktoso/commit/05cf81bcee34899511b79e7743b77804366bb6a7))
* **web:** keep sent handoffs as transcript receipts ([7308847](https://github.com/amoshydra/oktoso/commit/7308847e5cd72b1d701e4738f5a624e6f3645b57))
* **web:** link search and assistant references to messages ([a78f759](https://github.com/amoshydra/oktoso/commit/a78f7594d0854233753790b46ca0b992f67035a2))
* **web:** move sessions and copy the reference from details ([92b38ad](https://github.com/amoshydra/oktoso/commit/92b38ad237d48f8d0a8b1f97761697f0ff7f625e))
* **web:** persist question and edit/fork drafts ([7f581e5](https://github.com/amoshydra/oktoso/commit/7f581e5b8e2391f504d202c37c4c4975143fdc67))
* **web:** render agent activity edits as diffs ([fdc73ac](https://github.com/amoshydra/oktoso/commit/fdc73ac9deb6e0c2f8f9feb3be46c87ecbfa0832))
* **web:** render lineage as an icon-first family tree ([82316cc](https://github.com/amoshydra/oktoso/commit/82316cc8350e990d94b57bbca0c68d70a778c4a7))
* **web:** show activity time ranges and stabilize the composer status ([b7a3314](https://github.com/amoshydra/oktoso/commit/b7a3314287d0dfce696d5e9e8298753eeaecc2e1))
* **web:** surface unread sessions first ([4a0ebaf](https://github.com/amoshydra/oktoso/commit/4a0ebaffadaef1dafcfbe9ef8f9276450d17f367))
* **web:** use brain and eye glyphs for activity tiles ([34505d0](https://github.com/amoshydra/oktoso/commit/34505d0d30d21e318d476851baf3012d6dbc1228))


### Bug Fixes

* **assistant:** close on back and scope search to lineage ([4e21665](https://github.com/amoshydra/oktoso/commit/4e216652b8b0617ae92b19e3b27f52a05a7ba2fd))
* **assistant:** distinguish GPU queue timeouts ([213e0ff](https://github.com/amoshydra/oktoso/commit/213e0ff5883aefd5fdb75d4124212ebc48d19543))
* **attention:** restore idle-session questions after restart ([104f92a](https://github.com/amoshydra/oktoso/commit/104f92a6673ee6f99775c43419f826c6f6738ed5))
* **chat:** reserve a lane for the jump pill ([7d3f991](https://github.com/amoshydra/oktoso/commit/7d3f991c6d6d123ba1c5ff448caf3c2af3813cba))
* **even-g2:** align bridge spacing with the documented scale ([3172749](https://github.com/amoshydra/oktoso/commit/31727492e3ddd2f5c490f8dc4fffcba6372b8963))
* **even-g2:** keep lists as a six-line marker view ([e696a18](https://github.com/amoshydra/oktoso/commit/e696a184b1c4f08300736418fee1f0ea794c1507))
* **even-g2:** keep the list mirror window fixed ([0b94177](https://github.com/amoshydra/oktoso/commit/0b94177c3e70e630fe345692145113d322c16232))
* **even-g2:** stop the firmware scrolling the marker list ([f610262](https://github.com/amoshydra/oktoso/commit/f610262d85b2ddbc0e14f0ae563ab87019453710))
* **handoffs:** stack policy usage labels above values ([84fd6b6](https://github.com/amoshydra/oktoso/commit/84fd6b6f518e1cea08f19111aa00f10df2fd8754))
* **hub:** abort pending handoffs on a new user message ([4263a65](https://github.com/amoshydra/oktoso/commit/4263a6574770032fb8cd6381c4943454f8981b0a))
* **hub:** answer a proposed next step with the action ([272d061](https://github.com/amoshydra/oktoso/commit/272d061cb1c06ba118e1ca542402735c53fd028d))
* **hub:** derive the second failure route from the analysis ([2248a74](https://github.com/amoshydra/oktoso/commit/2248a742238dd89a828a33639a05f2aa8fc71ae0))
* **hub:** follow provider fork edges in lineage ([1e03202](https://github.com/amoshydra/oktoso/commit/1e03202a4684cf208776b7b561f78fcd9379c225))
* **hub:** give failure moments their named routes ([dc8fea0](https://github.com/amoshydra/oktoso/commit/dc8fea09f0af79bcc52509e5a5d1ba150f9c066f))
* **hub:** keep completed measurements and stop redundant next checks ([14a60fa](https://github.com/amoshydra/oktoso/commit/14a60faf7c5642d5543588b85c1e41f9da7310cf))
* **hub:** keep every question in a batch tool call ([d45f468](https://github.com/amoshydra/oktoso/commit/d45f468364127862a9ac024845cd5110cc4a2fd6))
* **hub:** make failure alternatives repair routes ([3d7352e](https://github.com/amoshydra/oktoso/commit/3d7352e05e7157462926d430333ccfbeff35e6b7))
* **hub:** read real transcripts correctly in reply moments ([ffa9d9c](https://github.com/amoshydra/oktoso/commit/ffa9d9c9af4c9e926a47ce2f298bb3a522729893))
* **hub:** stop suggesting acknowledgements and closers ([cc076cb](https://github.com/amoshydra/oktoso/commit/cc076cb6918ff205ada655c50cbf17a22cabea59))
* **sessions:** tolerate missing titles when renaming ([ba0e4f1](https://github.com/amoshydra/oktoso/commit/ba0e4f15ccfad0e6f382654520ea96b71c18634e))
* **ui:** polish question fields, media, undo, and inbox actions ([a58513f](https://github.com/amoshydra/oktoso/commit/a58513fdd234c37f4d87ebac80343ed345c0a4d2))
* **ui:** unclip composer selections and bridge accessibility ([96dcd7c](https://github.com/amoshydra/oktoso/commit/96dcd7cd656c3a4f9b8e280c934df5ce55e77008))
* **web,hub:** distinguish forks and include sibling forks ([31b3dc8](https://github.com/amoshydra/oktoso/commit/31b3dc871f77f96faf96b1ace3b1bde93dcbab71))
* **web:** center the composer icons and collapse before overflow ([ab028ce](https://github.com/amoshydra/oktoso/commit/ab028ce7612431f98a49e22fc500c87deb44a3d0))
* **web:** give the composer selection its own row ([8d50aed](https://github.com/amoshydra/oktoso/commit/8d50aedf47d798fec1087321cb1a66fe2aefbe2e))
* **web:** inset the sheet select chevrons ([bf759eb](https://github.com/amoshydra/oktoso/commit/bf759ebc4e47b27097d976e3afbb2e5a94751e81))
* **web:** keep chat scroll stable and float the jump pill ([3e0dcf1](https://github.com/amoshydra/oktoso/commit/3e0dcf111d578acacf2b41494361638f9af1ed94))
* **web:** order sent handoff receipts by time ([59ee26e](https://github.com/amoshydra/oktoso/commit/59ee26ecd43320d3a39beefb387c0f508c85ab11))
* **web:** place the move action at the directory field ([5ad3980](https://github.com/amoshydra/oktoso/commit/5ad398012443a715df9cfeb79283c4f280803e96))
* **web:** remove the jump pill background band ([9775da2](https://github.com/amoshydra/oktoso/commit/9775da2cd929e8953fb96f49edd6a4c980a8f635))
* **web:** remove the jump pill divider ([b8be252](https://github.com/amoshydra/oktoso/commit/b8be2523deb26496ad1233818e08b2a40d719651))
* **web:** remove the last message's bottom padding ([cac6cb5](https://github.com/amoshydra/oktoso/commit/cac6cb58e0707199dc6981bb86cbf16f50411b48))
* **web:** restore the message search empty states ([58b91ba](https://github.com/amoshydra/oktoso/commit/58b91ba5a68aef2f07e255709f527f58a924b270))
* **web:** right-align the move action on the directory row ([2fdbb00](https://github.com/amoshydra/oktoso/commit/2fdbb002082a060a5e183a9f289f77d374447083))
* **web:** sort sent handoffs by send time ([614ba9e](https://github.com/amoshydra/oktoso/commit/614ba9e224ced9f8238aa8e40fcf28368c11f98f))
* **web:** terminate lineage rails with an L ([b3de58f](https://github.com/amoshydra/oktoso/commit/b3de58fb68419271f2faaccd6b143460af000dae))
* **web:** tighten lineage row spacing ([80764e1](https://github.com/amoshydra/oktoso/commit/80764e1df1e67bc7a71f81817149f1e865f4f9dc))
* **web:** tighten the transcript bottom inset to 8px ([1fceedb](https://github.com/amoshydra/oktoso/commit/1fceedb35a3a01b774e8bb09128d4f1dbaf72433))
* **web:** wrap long details values and right-align actions ([729a90b](https://github.com/amoshydra/oktoso/commit/729a90b7c7e4e0a7da3d46834ce8618051d00b22))


### Miscellaneous Chores

* release 0.3.0 ([e2981e8](https://github.com/amoshydra/oktoso/commit/e2981e8d93834bb7505bebe6ee298728681d4e47))

## [0.2.8](https://github.com/amoshydra/oktoso/compare/v0.2.7...v0.2.8) (2026-11-23)


### Features

* **assistant:** add read-only project and global scopes ([598e6ed](https://github.com/amoshydra/oktoso/commit/598e6ed58afeb251c41d10f180af47e2a3d44125))
* **assistant:** ask a session read-only with one model call ([94b87c3](https://github.com/amoshydra/oktoso/commit/94b87c34b11a95704e7f7ed7b0ece61259d19f88))
* **assistant:** ask one session, read-only, in a hub-owned thread ([dbc156f](https://github.com/amoshydra/oktoso/commit/dbc156fa0ee50ea7adc87cbe0b0286df4ed25250))
* **assistant:** backfill the session as-of stamp for earlier turns ([c98002f](https://github.com/amoshydra/oktoso/commit/c98002fedc2a357484c7570b64e7116a82ceab6c))
* **assistant:** expire stale actions and mark interrupted runs ([6dae1e7](https://github.com/amoshydra/oktoso/commit/6dae1e7c77ab1a15488fbf46a5d410031b3ce855))
* **assistant:** find sessions and send to them from project and global ([6afb9c8](https://github.com/amoshydra/oktoso/commit/6afb9c8ff93f1a776a0371813691a026f2df785d))
* **assistant:** give the prompt a goal, a work state, and its failures ([0613dc7](https://github.com/amoshydra/oktoso/commit/0613dc758826e6f0204f30f6c348120831cc9f40))
* **assistant:** keep permission prompts in the inbox ([70d89e8](https://github.com/amoshydra/oktoso/commit/70d89e8ecf5b71b4a4a81d336182ab9f7bb342a5))
* **assistant:** let the session answer read its own transcript ([385daaf](https://github.com/amoshydra/oktoso/commit/385daafb9e575102391cacade3c993072d3e3a9c))
* **assistant:** make the agent endpoint a runtime setting ([9af3afb](https://github.com/amoshydra/oktoso/commit/9af3afba892b2fce6ef7699567578287f222f91c))
* **assistant:** page cross-session search instead of cutting at ten ([58f78a7](https://github.com/amoshydra/oktoso/commit/58f78a75a1261eca66cdacd9ce31d11a1c2a9407))
* **assistant:** page the transcript back to the start of a long session ([dd2b3a0](https://github.com/amoshydra/oktoso/commit/dd2b3a0adecbb9edb60c4f15e10c987843a1c082))
* **assistant:** pick the model at the composer and show the work ([f978409](https://github.com/amoshydra/oktoso/commit/f9784093b894f2b6855a4200c55db810f98c08d7))
* **assistant:** read across sessions from the overview thread ([b17c5c4](https://github.com/amoshydra/oktoso/commit/b17c5c4bd6da742b39f548414ed80bbd41c40a4f))
* **assistant:** read older turns on demand instead of stopping at the cap ([276918d](https://github.com/amoshydra/oktoso/commit/276918d40f5fdf5317681584a274254fb27fb8bf))
* **assistant:** render answers like a chat message ([2bd7ea5](https://github.com/amoshydra/oktoso/commit/2bd7ea5a76aaf48baa55696958c365dca3c93217))
* **assistant:** require a human to confirm any write ([afd0342](https://github.com/amoshydra/oktoso/commit/afd03428681382f9d7b9237061816a9cfbfbb67a))
* **assistant:** say how much of the session an answer read ([f7f6432](https://github.com/amoshydra/oktoso/commit/f7f643257610db1677fe3201adfcad12d4f2138e))
* **assistant:** search every session from any thread ([4d79719](https://github.com/amoshydra/oktoso/commit/4d7971991367c84fd21a2cce1d6a658b903b0dce))
* **assistant:** show when a turn happened and how old the session was ([1a4d837](https://github.com/amoshydra/oktoso/commit/1a4d8374be05f375d84c6a096747fc39b6654639))
* **chat:** add last-turn undo and redo ([d9849ab](https://github.com/amoshydra/oktoso/commit/d9849ab87ddd89c6fa44cf852aa6298dea1576f7))
* **chat:** add opt-in file restore and gate Open WebUI undo ([a4e9370](https://github.com/amoshydra/oktoso/commit/a4e9370e87c4da00f18e0597f1a2ba58703327ac))
* **chat:** show a compaction while it is running ([2ec280d](https://github.com/amoshydra/oktoso/commit/2ec280da00882b82a6b73b4b1d79094748ec64ec))
* **chat:** surface a failed compaction and offer retry ([1a0a373](https://github.com/amoshydra/oktoso/commit/1a0a3739dde502405947c7d689c28e201249485e))
* **events:** let a wearable ask for a slower keepalive ([a0e2401](https://github.com/amoshydra/oktoso/commit/a0e2401b16c947b3bde34b74082dabbb77b15925))
* **g2:** answer a batch question by question on the glass ([f7498b7](https://github.com/amoshydra/oktoso/commit/f7498b7b5f8e45787c4c4e0e6f3f7f5de3dc66ea))
* **g2:** make the answer screen a complete response surface ([6411d28](https://github.com/amoshydra/oktoso/commit/6411d2886d2605a32dbe413b7bbf9834bc5c4917))
* **g2:** number answers and mark actions with a chevron ([7c12923](https://github.com/amoshydra/oktoso/commit/7c12923f530c2e563584c928d3e0583aa2361999))
* **g2:** review a single answer before sending ([393b073](https://github.com/amoshydra/oktoso/commit/393b073845548a9bcdc3344b7919aae63524a7cb))
* **g2:** suggest answers per batch question ([cfc90ff](https://github.com/amoshydra/oktoso/commit/cfc90ffe0ee0a7f067ed78a624bab0ae57007043))
* **media:** play videos in the preview sheet instead of downloading ([7d491ba](https://github.com/amoshydra/oktoso/commit/7d491ba8048e50bfa69e314b71f0e4db122ac58e))
* **media:** stream file-part video through a preview ticket ([d629a98](https://github.com/amoshydra/oktoso/commit/d629a98f3d6358feef1215bf932325474d44fb85))
* **search:** name the providers that could not answer ([29e6bbf](https://github.com/amoshydra/oktoso/commit/29e6bbfa8eefcb4952a970557e4f2d353a2cb4ee))
* **settings:** seal provider keys at rest ([c7d9744](https://github.com/amoshydra/oktoso/commit/c7d9744fc1b9490633e3e37999c627c5644ac723))


### Bug Fixes

* **assistant:** bound the history read and show the compaction in the evidence line ([f09d3de](https://github.com/amoshydra/oktoso/commit/f09d3de62656caee8d377b667f27d5aad0a9cd12))
* **assistant:** cap activity before the turn is stored ([7dc7315](https://github.com/amoshydra/oktoso/commit/7dc7315172924a2832f72264012b457ed6d6b71e))
* **assistant:** give the session assistant the evidence, not a summary ([6c7e781](https://github.com/amoshydra/oktoso/commit/6c7e781f32e429c29344d8bed1e5d2712fedd66a))
* **assistant:** keep the end of long messages and drop old turns first ([4dcd5c2](https://github.com/amoshydra/oktoso/commit/4dcd5c265d7a53b603aa886cde96e00c0a761b3f))
* **assistant:** make a decision atomic and a cancel unconditional ([9cca439](https://github.com/amoshydra/oktoso/commit/9cca439ada74ac35bb59b5b323f80739b3c40234))
* **assistant:** put activity before the answer and match the chat tiles ([297ef92](https://github.com/amoshydra/oktoso/commit/297ef92eee92dbc2d1917422d23700282df047b6))
* **assistant:** redact tool output and skip unchanged history scans ([4ac5206](https://github.com/amoshydra/oktoso/commit/4ac52069bf7e3afd4eaab96aa1be2585aa41cd8b))
* **assistant:** send the provider key to the model endpoint ([a1eb004](https://github.com/amoshydra/oktoso/commit/a1eb004e533d2c7dcdee5bc82fa589803f2da8dc))
* **g2:** keep the chat's pending question live ([2153276](https://github.com/amoshydra/oktoso/commit/21532765ef8ead5c33780776b9e446fdd807fb98))
* **g2:** name the batch handoff and drop redundant answer rows ([d8e0cb9](https://github.com/amoshydra/oktoso/commit/d8e0cb9569321f9f9956a44ba795877bdc3e33ec))
* **g2:** only treat an exact free-answer sentinel as free text ([ebe6e63](https://github.com/amoshydra/oktoso/commit/ebe6e631147798185867fbdc3236a79df09cf960))
* **media:** show and stream video attachments in messages ([82fb2e1](https://github.com/amoshydra/oktoso/commit/82fb2e1ccda5bf599d29dc369eb3dc8d5751ca77))
* **opencode:** name the missing file when a project read 404s ([b16ca29](https://github.com/amoshydra/oktoso/commit/b16ca29e6f791f80b8809991458a80eb8fc42db2))
* **settings:** accept nullable keys when sealing an update ([3904724](https://github.com/amoshydra/oktoso/commit/39047241ff6cd9b1a55ac6b57c32392339758ee4))
* **web:** point the endpoint placeholder at a neutral OpenAI path ([a3a3efb](https://github.com/amoshydra/oktoso/commit/a3a3efb33d6212fe7e8c63c0f59d4c95c6512259))


### Performance Improvements

* **g2:** batch live updates and poll only as a fallback ([e77ae4e](https://github.com/amoshydra/oktoso/commit/e77ae4e509456bf67c1bbf157c7f1942362bf833))
* **g2:** resume the event stream and back off polling when it drops ([0ee676e](https://github.com/amoshydra/oktoso/commit/0ee676e2d3508d31877cc7fe4eb1049f644d07a3))
* **media:** stream provider files and forward seeks upstream ([da94289](https://github.com/amoshydra/oktoso/commit/da94289c16eee0e528eab9ce1ba41ad9adfb7c80))

## [0.2.7](https://github.com/amoshydra/oktoso/compare/v0.2.6...v0.2.7) (2026-11-19)


### Features

* **g2:** always offer Stop in the chat menu ([394b97e](https://github.com/amoshydra/oktoso/commit/394b97e2a8c970acaa008e6b37614a5b46d79786))


### Bug Fixes

* **g2:** redeclare the menu when a turn starts reasoning ([702e73d](https://github.com/amoshydra/oktoso/commit/702e73d3c9561e0126a2bc846b0ef4f3afd80b70))
* **g2:** repaint when only the menu changed ([38da1d7](https://github.com/amoshydra/oktoso/commit/38da1d750180fb053264b1deec86d715f5a1cca8))

## [0.2.6](https://github.com/amoshydra/oktoso/compare/v0.2.5...v0.2.6) (2026-11-19)


### Features

* **g2:** add the contextual menu shortcuts ([60918fc](https://github.com/amoshydra/oktoso/commit/60918fc3ee67e73bb7337a10d959d41cbef2baea))
* **g2:** land from the launch source, and sleep with the wearer ([43af007](https://github.com/amoshydra/oktoso/commit/43af0073402c0ec3cfe03b026ae648181c14aa39))
* **g2:** name the provider on error rows ([423172a](https://github.com/amoshydra/oktoso/commit/423172a2de392800a891b1a5e1effa11b7afdab6))
* **g2:** stop from the long-press menu, and never strand the screen ([480e634](https://github.com/amoshydra/oktoso/commit/480e634e0da7590b2c65b0bc2c7809a51fb67bb2))
* **g2:** surface provider state and failed turns ([c7d6135](https://github.com/amoshydra/oktoso/commit/c7d613536242ddac51c2d3c05e69a90fd603b28e))


### Bug Fixes

* **g2:** never gate painting on the wear sensor ([7428d94](https://github.com/amoshydra/oktoso/commit/7428d9431bc49196f6110e91e9359bd2ce51e216))
* **g2:** redeclare the menu when the turn starts or ends ([a220c15](https://github.com/amoshydra/oktoso/commit/a220c15b025b0791c56577922f66610ea34598b3))

## [0.2.5](https://github.com/amoshydra/oktoso/compare/v0.2.4...v0.2.5) (2026-11-19)


### Features

* **g2:** make an empty inbox point at the work ([172b246](https://github.com/amoshydra/oktoso/commit/172b246c43e63100b6e1e7c1bb2533f1fae4fc3b))
* **g2:** make voice reply the first row ([f64c9ec](https://github.com/amoshydra/oktoso/commit/f64c9ec3edefe7ec6c86a3ac946fbe63ace82239))
* **g2:** one line for an empty inbox ([7611b40](https://github.com/amoshydra/oktoso/commit/7611b40c2b9227e4df68e752cdbba2ae05f523ab))
* **g2:** page through recent sessions ([5479237](https://github.com/amoshydra/oktoso/commit/54792372d89d9bb9e7c957ef1e7f882fa084da12))
* **g2:** send a voice reply from the glasses ([eb2b235](https://github.com/amoshydra/oktoso/commit/eb2b2356eb53f1fb6898a4d5821f77b2cdeb2342))
* **templates:** list and start configured templates ([195a6f3](https://github.com/amoshydra/oktoso/commit/195a6f3a7f2acf0ffc173dd2584c1e19a34528a4))
* **web:** start automation templates from Settings ([91da8fc](https://github.com/amoshydra/oktoso/commit/91da8fc992dbeb8ac10f864457b34ee2da2b4d36))


### Bug Fixes

* **g2:** keep the voice reply on the glasses, and say what failed ([e03271a](https://github.com/amoshydra/oktoso/commit/e03271acc02e078f30bbfd8b72c5a119a5bcdf8f))
* **g2:** land on the reply that was just sent ([4b9a6ce](https://github.com/amoshydra/oktoso/commit/4b9a6cefa5a56d486bf1ca378898c2cd60aa8c81))
* **g2:** repaint the chat after a voice reply ([6442c52](https://github.com/amoshydra/oktoso/commit/6442c52d503ebf7410516d33b3baf18450a1eb6c))
* **templates:** close the review findings on the start surface ([24e756f](https://github.com/amoshydra/oktoso/commit/24e756f38701ff20d12c78ffeb22a2ae0d45201c))

## [0.2.4](https://github.com/amoshydra/oktoso/compare/v0.2.3...v0.2.4) (2026-11-18)


### Bug Fixes

* **chat:** stop showing a false empty transcript while loading ([55a0f30](https://github.com/amoshydra/oktoso/commit/55a0f30aa412f7b0ded14cf7be30c68d14561907))

## [0.2.3](https://github.com/amoshydra/oktoso/compare/v0.2.2...v0.2.3) (2026-11-16)


### Features

* **g2:** request compact replies and show Tap reply ([0df482c](https://github.com/amoshydra/oktoso/commit/0df482c9b2270784caf696adaab88d5b9f565483))
* **reply:** improve suggestion content for failure and challenge ([bee2d76](https://github.com/amoshydra/oktoso/commit/bee2d7618054bfa38c3889ef929ec20ba5b14da0))
* **sessions:** rename sessions across providers ([dca6da6](https://github.com/amoshydra/oktoso/commit/dca6da6a80203f3ef88d8e9371646760125c2606))


### Bug Fixes

* **hub:** ground reply suggestions in the latest turn ([5f601d4](https://github.com/amoshydra/oktoso/commit/5f601d4750e79c5250c4a0adfbe5c3b352675c16))
* **reply:** keep G2 suggestions usable without a keyboard ([98ca499](https://github.com/amoshydra/oktoso/commit/98ca499a7b33ec90e868b8fb5794ee5cbd0fd75d))
* **sessions:** expire a stale busy run after any prior idle ([a522643](https://github.com/amoshydra/oktoso/commit/a522643f7ebd8ec96564e8c21c5907ad03bb793e))
* **sessions:** stop stale running state and deleted session cache ([6bcd0b5](https://github.com/amoshydra/oktoso/commit/6bcd0b5aa0d8f0be3012cc461fea694a855b7737))
* settle the rebase review findings ([d15a3f1](https://github.com/amoshydra/oktoso/commit/d15a3f149956dcb7bd32ad7b078ff630a83af851))
* **web:** close accessibility follow-ups for overlays and panels ([d3a4862](https://github.com/amoshydra/oktoso/commit/d3a4862161629c8336554084e24defab657c2413))
* **web:** improve accessibility semantics and focus handling ([6d1ac43](https://github.com/amoshydra/oktoso/commit/6d1ac43252d52ea7a3cd3e630d92dd867be08793))
* **web:** restore Escape for the desktop details column ([f9d17c8](https://github.com/amoshydra/oktoso/commit/f9d17c8617a348a88fce0a7a1f6bcf640336b8b2))
* **web:** stop mobile headers from colliding ([c8fb407](https://github.com/amoshydra/oktoso/commit/c8fb407f5c73d67c9086423aaad80d5d043be0ca))

## [0.2.2](https://github.com/amoshydra/oktoso/compare/v0.2.1...v0.2.2) (2026-11-15)


### Features

* **backup:** snapshot and restore the hub data directory ([2631531](https://github.com/amoshydra/oktoso/commit/2631531ebd89e59aff0e598fc9454b8a9af5e223))
* **hardening:** metrics, log redaction, and packaging ([40619e9](https://github.com/amoshydra/oktoso/commit/40619e93d9d09b26aa8bf7aa3f2d53686c336a4e))
* **local-data:** export sessions and own every local store ([984437e](https://github.com/amoshydra/oktoso/commit/984437e135a64f1fa166f0ba86ba107b1d6a116e))
* **overview:** report usage on the renamed dashboard ([879c968](https://github.com/amoshydra/oktoso/commit/879c9688cc61d53b90f6c7ab0e8543ae9973e071))
* **recall:** cache transcripts locally behind an opt-in ([c69af78](https://github.com/amoshydra/oktoso/commit/c69af784af01c8b7f17165e872838de031b415c2))
* **recall:** index cached transcripts for search ([1aa8dc1](https://github.com/amoshydra/oktoso/commit/1aa8dc1d05679564bdeede3cbcadeb7d82e0f380))
* **search:** add the messages scope with highlighted snippets ([51b77ac](https://github.com/amoshydra/oktoso/commit/51b77ac13f7962f66387f2842dcb0b8d729db142))
* **search:** expose the transcript index over HTTP ([8302580](https://github.com/amoshydra/oktoso/commit/830258091769309332dafca7799367d616da5d62))
* **sessions:** resolve and show a session's lineage ([f7d4881](https://github.com/amoshydra/oktoso/commit/f7d488198ea1a2943f27a59d4426749cdc9d4a50))
* **web:** use the wide field on list pages ([2de7fdf](https://github.com/amoshydra/oktoso/commit/2de7fdfc214d6bb84c6ad790ade17606cbb5931b))


### Bug Fixes

* **auth:** throttle pairing attempts ([1247db5](https://github.com/amoshydra/oktoso/commit/1247db500902ee0e2a8aabfa3b9b7c0c5081e811))
* **automation:** do not fake success on a form that cannot be answered ([5cfc080](https://github.com/amoshydra/oktoso/commit/5cfc080ca6758b69d157eeccf3d12852adc9e016))
* **backup:** keep restores inside the data directory ([ed4b8f8](https://github.com/amoshydra/oktoso/commit/ed4b8f8be3c5004c27e4287e44bdb5bab08f82b3))
* **logs:** keep diagnostics while masking secrets ([c0f3257](https://github.com/amoshydra/oktoso/commit/c0f3257444f775d33ae2bd87356f0dd129d52571))
* **metrics:** require the owner token and keep series stable ([02a6455](https://github.com/amoshydra/oktoso/commit/02a64557c71e7278b64234e5c8ffb5b2ab207272))
* **recall:** make the index survive compaction, reload, and opt-out ([1a1fde5](https://github.com/amoshydra/oktoso/commit/1a1fde52afa980a657c2fb5cc9a784d98c63d5d3))
* **recall:** make the transcript cache safe under concurrency ([22590b7](https://github.com/amoshydra/oktoso/commit/22590b734f4482372179f7ed27ab481d34645df9))
* **sessions:** keep the real error code when the first prompt fails ([4c79801](https://github.com/amoshydra/oktoso/commit/4c79801776a6dd21909c72f0c0223b0eb08f2245))
* **sessions:** send the first prompt when creating with text ([1a9ed31](https://github.com/amoshydra/oktoso/commit/1a9ed31199bf91e52199e43e9ca3f3abf77e2a2f))
* **web:** align the chat panel to the reading column ([d1a0747](https://github.com/amoshydra/oktoso/commit/d1a0747291ff59c01bfe50d220fc8f1422f0a53b))
* **web:** consolidate icons and type roles ([962c6b1](https://github.com/amoshydra/oktoso/commit/962c6b13ec7b6af7aeeca88debf5e3014270421b))
* **web:** resolve the first audit batch ([9d19144](https://github.com/amoshydra/oktoso/commit/9d191446dea7eab9e58507cf84302682e4685436))

## [0.2.1](https://github.com/amoshydra/oktoso/compare/v0.2.0...v0.2.1) (2026-11-15)


### Features

* **web:** float scroll-to-latest and fade transcript edges ([16237fb](https://github.com/amoshydra/oktoso/commit/16237fb251f490591508553a10869cdf9f34de53))


### Bug Fixes

* **automation:** answer provider forms through the form action ([871cfae](https://github.com/amoshydra/oktoso/commit/871cfae4f4dfa8823dbe81ec320e227815001bab))

## [0.2.0](https://github.com/amoshydra/oktoso/compare/v0.1.31...v0.2.0) (2026-11-15)


### Features

* **automation:** abort in-flight actions on pause ([321a687](https://github.com/amoshydra/oktoso/commit/321a687b69c53c970491b1665d5fbc485ace6696))
* **automation:** add MCP tools and CLI controls ([f12bc4c](https://github.com/amoshydra/oktoso/commit/f12bc4c1754837968863ac48c5f9d6c8c192a59c))
* **automation:** add session, schedule, notify, and retry ([5c9c414](https://github.com/amoshydra/oktoso/commit/5c9c4140c607ebf40676917fd263e215d6b8297c))
* **automation:** add the supervisor slice ([01c700d](https://github.com/amoshydra/oktoso/commit/01c700d8b9c3e9d6248d87e639cfb59bdcd5f01b))
* **automation:** remember approved shapes ([4a7e7fd](https://github.com/amoshydra/oktoso/commit/4a7e7fd69f4abf6a5e659f76b883fe9a3cbe5d16))
* **automation:** start sessions from templates ([2a03936](https://github.com/amoshydra/oktoso/commit/2a03936f85a4b7f7925eecaf2f515e9c3730afb4))
* **g2:** show automation approvals in the inbox ([02284fc](https://github.com/amoshydra/oktoso/commit/02284fc0e6dc52bf28b9b17311700b3784425ec9))
* **mcp:** expose oktoso://automation with subscriptions ([cf5a688](https://github.com/amoshydra/oktoso/commit/cf5a688dd0a06b4172fb68186a008c6b3c991239))
* **notifications:** add contracts and config ([f5e2dce](https://github.com/amoshydra/oktoso/commit/f5e2dce2abc399560fbb26fbddba686118031201))
* **notifications:** add subscription and settings routes ([1c401bb](https://github.com/amoshydra/oktoso/commit/1c401bbc15077c9265d9ddf546bed8dddd75b783))
* **notifications:** deliver through Web Push ([6fe7506](https://github.com/amoshydra/oktoso/commit/6fe7506bb182bf018318f672412f33a102355f7e))
* **notifications:** route attention events to channels ([a707371](https://github.com/amoshydra/oktoso/commit/a7073712f47953bd31824c57f26c74adb3fe308e))
* **settings:** add the notification panel ([8bea9ce](https://github.com/amoshydra/oktoso/commit/8bea9ce297daad149e7584f3e4fb75aecb46567c))
* **web:** add the notification service worker and deep links ([cd031d2](https://github.com/amoshydra/oktoso/commit/cd031d20071d7ce47c3c0d81512b66a0ae8ee629))
* **web:** queue sends while offline and cache the last session list ([329a2a2](https://github.com/amoshydra/oktoso/commit/329a2a290fe05a4b21dd60c86ce06efec2992ea5))


### Bug Fixes

* **automation:** make approvals actionable without exposing the plan ([b387545](https://github.com/amoshydra/oktoso/commit/b387545f4026affb30fa542a69f16929ffb7822c))
* **mcp:** bound and scope automation_list ([4cca8b4](https://github.com/amoshydra/oktoso/commit/4cca8b446cea358cfa4d44b2f72400307689773a))
* **web:** keep the offline note outside the composer status branch ([17f9f98](https://github.com/amoshydra/oktoso/commit/17f9f98b5d01c2350838316bc25b7ef367b6a59f))


### Miscellaneous Chores

* release 0.2.0 ([8c886cb](https://github.com/amoshydra/oktoso/commit/8c886cb712c855a5f1e7f4f333902b7d15fe2f91))

## [0.1.31](https://github.com/amoshydra/oktoso/compare/v0.1.30...v0.1.31) (2026-11-15)


### Features

* **web:** render mermaid diagrams in the transcript ([5330245](https://github.com/amoshydra/oktoso/commit/53302451e32bec409d07406899b654edf3f465ca))

## [0.1.30](https://github.com/amoshydra/oktoso/compare/v0.1.29...v0.1.30) (2026-11-14)


### Features

* **chat:** collapse the mobile composer to one row ([360cb27](https://github.com/amoshydra/oktoso/commit/360cb27ed5b0cf1f1c3df568bf433a46b23535c6))
* **chat:** keep steer as the send default and disclose queue ([cd1788a](https://github.com/amoshydra/oktoso/commit/cd1788af009e93af30923df1c3d0d2d4e7e92a39))
* **reply:** warm suggestions for the visible session ([4fe80de](https://github.com/amoshydra/oktoso/commit/4fe80deb72faa4d15d13aedf649e969e757335df))


### Bug Fixes

* **reply:** ground suggestions in the current request ([d6bb7ba](https://github.com/amoshydra/oktoso/commit/d6bb7bacfdc7a14d9c9be800022e005e90de9d3a))
* **web:** align the mobile composer controls ([44eba19](https://github.com/amoshydra/oktoso/commit/44eba19e2f3bacb5238844e5a57829f833c17218))


### Performance Improvements

* **reply:** share in-flight generations and unblock the G2 reply screen ([805733c](https://github.com/amoshydra/oktoso/commit/805733cf7118183cc7f49f30d31bba7b8f505153))

## [0.1.29](https://github.com/amoshydra/oktoso/compare/v0.1.28...v0.1.29) (2026-11-14)


### Features

* **attention:** show question choice detail and custom answers ([0e42cd4](https://github.com/amoshydra/oktoso/commit/0e42cd4114dc25b9396460566c25b3d9b1269a64))
* **chat:** preview files and redesign agent activity as tiles ([e0ccab4](https://github.com/amoshydra/oktoso/commit/e0ccab4f9d96f6a8983546632474e172ad46732b))
* **chat:** queue OpenCode messages while the agent runs ([ed8ce4a](https://github.com/amoshydra/oktoso/commit/ed8ce4a7b396a49c30483af50d80e1a75c71c70e))
* **chat:** show background shells and running subagents ([4ae6301](https://github.com/amoshydra/oktoso/commit/4ae630178823c09e8d8e8329bfbafce34daf1f33))
* **files:** render HTML previews in a sandboxed frame ([6d4d70a](https://github.com/amoshydra/oktoso/commit/6d4d70a43a64006d3b3de3a2997e9fd171286f4b))
* **reply:** always suggest a way forward ([b64bcd3](https://github.com/amoshydra/oktoso/commit/b64bcd3df7c4f617ed3edf82d211f34051a9d8ef))
* **sessions:** retry the latest OpenCode turn on another model ([8ea86b1](https://github.com/amoshydra/oktoso/commit/8ea86b1d9f2eef1e74377c812b5a5b1bd666cde3))
* **ui:** nest subagents under their parent ([ff62464](https://github.com/amoshydra/oktoso/commit/ff6246497634afe4f0b9e56c74c1ccc421efd593))
* **web:** add a subagent scope to the sessions list ([96d1ab3](https://github.com/amoshydra/oktoso/commit/96d1ab30dc067df3e3de93fd66f7895ff4541896))


### Bug Fixes

* **chat:** keep the provider's part order in a message ([a2c7426](https://github.com/amoshydra/oktoso/commit/a2c74267323a268f9c5fcdabebe432d4a2a0701e))
* **chat:** make the running send mode truthful ([a6235cf](https://github.com/amoshydra/oktoso/commit/a6235cfa2a58fd8398b3846af709e9875b38d15e))
* **chat:** render embedded images in a read step ([a1d487e](https://github.com/amoshydra/oktoso/commit/a1d487e802b239c2af56f12a12000db7c51de291))
* **chat:** track subagent liveness from the child session ([199624a](https://github.com/amoshydra/oktoso/commit/199624ad4d37cfcecf0fb12707cbb407b85d3f1e))
* **opencode:** request steer explicitly ([bc0d0b9](https://github.com/amoshydra/oktoso/commit/bc0d0b98b13d9aa4f55e8b97f45d01fd7519bdf6))
* **web:** restore the mobile chat width ([d035f80](https://github.com/amoshydra/oktoso/commit/d035f80969735f6008b14f40067bf7c2db931f23))

## [0.1.28](https://github.com/amoshydra/oktoso/compare/v0.1.27...v0.1.28) (2026-11-09)


### Features

* **web:** paste files and images into the composer ([b0b0d68](https://github.com/amoshydra/oktoso/commit/b0b0d68ad61a9c5f3c1f3315f63d2f6b51c806e9))

## [0.1.27](https://github.com/amoshydra/oktoso/compare/v0.1.26...v0.1.27) (2026-11-09)


### Features

* **g2:** implement glass UX audit fixes ([72ec0b1](https://github.com/amoshydra/oktoso/commit/72ec0b1186ffa840f988f2714e6fc7938ff79f20))


### Bug Fixes

* **reply:** classify direct corrections as challenges ([3ff48aa](https://github.com/amoshydra/oktoso/commit/3ff48aa5f696bfd7c75007c27cb8ac344cb77778))

## [0.1.26](https://github.com/amoshydra/oktoso/compare/v0.1.25...v0.1.26) (2026-11-09)


### Features

* add reply audit and decision-state suggestions ([cac09ed](https://github.com/amoshydra/oktoso/commit/cac09ed99443165628e58b4c3fd69c858eb4ecc4))

## [0.1.25](https://github.com/amoshydra/oktoso/compare/v0.1.24...v0.1.25) (2026-11-08)


### Bug Fixes

* **web:** stop long session titles overflowing the mobile composer ([82cabad](https://github.com/amoshydra/oktoso/commit/82cabad1d217ef548df19075f26e2b1351a0baef))

## [0.1.24](https://github.com/amoshydra/oktoso/compare/v0.1.23...v0.1.24) (2026-11-08)


### Features

* **web:** group model options by provider ([aa57eb6](https://github.com/amoshydra/oktoso/commit/aa57eb68a13a8ecf8ccbb33eb151a5a593b1ac3f))

## [0.1.23](https://github.com/amoshydra/oktoso/compare/v0.1.22...v0.1.23) (2026-11-07)


### Bug Fixes

* **hub:** cap unknown-provider operations and health checks ([b886082](https://github.com/amoshydra/oktoso/commit/b88608280df95724de009122917ef798e9b61f97))

## [0.1.22](https://github.com/amoshydra/oktoso/compare/v0.1.21...v0.1.22) (2026-11-07)


### Bug Fixes

* **hub:** keep slow providers from blocking reads ([7fb9368](https://github.com/amoshydra/oktoso/commit/7fb9368ab514d396689a004de83dc4911530c7ab))
* **web:** align page chrome, icons, and control sizing ([f4420ea](https://github.com/amoshydra/oktoso/commit/f4420ea1ea863e8fc8b756e1c9d4f0bfb69c16e5))

## [0.1.21](https://github.com/amoshydra/oktoso/compare/v0.1.20...v0.1.21) (2026-11-07)


### Bug Fixes

* **g2:** recover unsent messages after a reload ([da9abae](https://github.com/amoshydra/oktoso/commit/da9abae8169164f6e8c44beadc28ddce2888b974))
* **hub:** dedupe concurrent sends with the same key ([2a13559](https://github.com/amoshydra/oktoso/commit/2a13559a10a086566f7b393e42519e92ceadc857))
* **web:** keep a failed prompt as the session draft ([cb06a5f](https://github.com/amoshydra/oktoso/commit/cb06a5fb510c9900f0860691c59feb2f0d491e06))

## [0.1.20](https://github.com/amoshydra/oktoso/compare/v0.1.19...v0.1.20) (2026-11-07)


### Bug Fixes

* **g2:** make every send visible, bounded, and idempotent ([53dc480](https://github.com/amoshydra/oktoso/commit/53dc4801cef96eacb0980fad85612d0ce8b726bd))

## [0.1.19](https://github.com/amoshydra/oktoso/compare/v0.1.18...v0.1.19) (2026-11-07)


### Bug Fixes

* **hub:** extend idempotency retention and guard key reuse ([b8b34aa](https://github.com/amoshydra/oktoso/commit/b8b34aa6d025acd0368d6b48e3daaf7ec368431a))

## [0.1.18](https://github.com/amoshydra/oktoso/compare/v0.1.17...v0.1.18) (2026-11-07)


### Bug Fixes

* **web:** surface send failures before the optimistic message ([0666aeb](https://github.com/amoshydra/oktoso/commit/0666aeb74e3f32633881c576cb1f592d2c6e1377))

## [0.1.17](https://github.com/amoshydra/oktoso/compare/v0.1.16...v0.1.17) (2026-11-07)


### Bug Fixes

* **web:** generate IDs without secure-context APIs ([eae569c](https://github.com/amoshydra/oktoso/commit/eae569c6d4f6c1fe18e82dbd95fa334fa101d5cf))

## [0.1.16](https://github.com/amoshydra/oktoso/compare/v0.1.15...v0.1.16) (2026-11-04)


### Bug Fixes

* **opencode:** detect running sessions from time.busy ([c30b0bc](https://github.com/amoshydra/oktoso/commit/c30b0bce3b58fdbaf4f09b89f3353d955932c7cf))

## [0.1.15](https://github.com/amoshydra/oktoso/compare/v0.1.14...v0.1.15) (2026-11-04)


### Features

* **chat:** add optimistic sends, retry, and edit-and-fork ([1802c5a](https://github.com/amoshydra/oktoso/commit/1802c5a60462ac5fd3d270a42a7825efd7ab01c2))
* **g2:** add gated voice replies through hub transcription ([6e552ee](https://github.com/amoshydra/oktoso/commit/6e552ee621e1e5dc37ed18ba2bab523ec19aab38))
* **openwebui:** send attachments and map folders ([3474454](https://github.com/amoshydra/oktoso/commit/3474454dfc23d70ff1ebaff959c67080627df922))
* **search:** query provider history for sessions ([d48de20](https://github.com/amoshydra/oktoso/commit/d48de20858798050bf9bff255c3c03cf3f20bf09))
* **web:** add URL routing and history navigation ([0a444bb](https://github.com/amoshydra/oktoso/commit/0a444bbc173ff676dc629e898aec37f27b6ab772))


### Bug Fixes

* **openwebui:** resolve folders from folder chat lists ([732e5f9](https://github.com/amoshydra/oktoso/commit/732e5f98a07ca3b7e01f075790ef8e9ba16f4cd9))

## [0.1.14](https://github.com/amoshydra/oktoso/compare/v0.1.13...v0.1.14) (2026-11-03)


### Bug Fixes

* **hub:** scope attention sync to the owning provider ([9b2741f](https://github.com/amoshydra/oktoso/commit/9b2741f30e43ca405cc459b3124d16faa62db120))

## [0.1.13](https://github.com/amoshydra/oktoso/compare/v0.1.12...v0.1.13) (2026-11-03)


### Features

* **hub:** support remote providers with health backoff ([a4ab06d](https://github.com/amoshydra/oktoso/commit/a4ab06d1a1bc4ac4043462cf2e76c4c0046da39f))

## [0.1.12](https://github.com/amoshydra/oktoso/compare/v0.1.11...v0.1.12) (2026-11-02)


### Features

* **mcp:** add a stdio bridge for OpenCode ([88c773a](https://github.com/amoshydra/oktoso/commit/88c773a428bc75fc21cd68044c2d95c284c4ab34))
* **mcp:** expose attention and session resources ([660324b](https://github.com/amoshydra/oktoso/commit/660324b939a3f1205ae976adc515c130c1b83238))
* **mcp:** host the tool surface over streamable HTTP ([00b4941](https://github.com/amoshydra/oktoso/commit/00b49412ba5366feb14d05d83bfba24ee7c496e9))

## [0.1.11](https://github.com/amoshydra/oktoso/compare/v0.1.10...v0.1.11) (2026-11-02)


### Features

* **chat:** add attachments, branches, and retry ([7b54736](https://github.com/amoshydra/oktoso/commit/7b547361dca91d33b96c895195c226d207993d81))
* **chat:** add message copy and hub-backed dictation ([8d531be](https://github.com/amoshydra/oktoso/commit/8d531befe93700048c3600566010206d0339ea99))


### Bug Fixes

* **chat:** preserve provider message order on refresh ([ab3a91d](https://github.com/amoshydra/oktoso/commit/ab3a91dd7d0db9fab940425288234f4e89524720))

## [0.1.10](https://github.com/amoshydra/oktoso/compare/v0.1.9...v0.1.10) (2026-11-02)


### Features

* **chat:** add the desktop session sidebar ([4e066c2](https://github.com/amoshydra/oktoso/commit/4e066c268aeba6c2a087093006c8462a11c91289))
* **chat:** rebuild the chat surface ([40b0d15](https://github.com/amoshydra/oktoso/commit/40b0d1541cf440dd8c9de925943d5b73e939c961))


### Bug Fixes

* **chat:** compact the mobile selection picker ([76484f9](https://github.com/amoshydra/oktoso/commit/76484f91a67b298d60767bedb7064bded9bcfea9))
* **chat:** move the mobile picker inline with a compact send ([d2f5574](https://github.com/amoshydra/oktoso/commit/d2f5574b6a404690e43db27facfba51611036acb))
* **chat:** resolve OpenCode file links through the provider filesystem ([f785dd3](https://github.com/amoshydra/oktoso/commit/f785dd3c3d7eb4029ee2045646d2ceb6ed4f6ebc))

## [0.1.9](https://github.com/amoshydra/oktoso/compare/v0.1.8...v0.1.9) (2026-11-01)


### Features

* **brand:** add Oktoso mark, app icons, and README visuals ([a8479c3](https://github.com/amoshydra/oktoso/commit/a8479c32afe80c0649c65a064c065fe68b8d1743))


### Bug Fixes

* **hub:** polish pairing page and terminal flow ([5ca6b27](https://github.com/amoshydra/oktoso/commit/5ca6b2787f903884ea787286c723cd441706ecea))

## [0.1.8](https://github.com/amoshydra/oktoso/compare/v0.1.7...v0.1.8) (2026-11-01)


### Features

* **hub:** store the config in the platform config directory ([17482ed](https://github.com/amoshydra/oktoso/commit/17482edd715abd41a663c0c302a7165bf1ea505e))
* **ui:** use Inter and IBM Plex Mono ([b918844](https://github.com/amoshydra/oktoso/commit/b91884487414c379c2b1e18c704aec0ff76659bf))

## [0.1.7](https://github.com/amoshydra/oktoso/compare/v0.1.6...v0.1.7) (2026-11-01)


### Features

* **providers:** add provider management from the web UI ([fa106d9](https://github.com/amoshydra/oktoso/commit/fa106d9d243e9323f988ff4ddbe69966c8520e05))

## [0.1.6](https://github.com/amoshydra/oktoso/compare/v0.1.5...v0.1.6) (2026-11-01)


### Bug Fixes

* **hub:** accept pairing confirmations from embedded webviews ([9f8aadb](https://github.com/amoshydra/oktoso/commit/9f8aadb3602fc7015e4235083a41b3e31314119c))
* **hub:** accept proxy and webview pairing confirmations ([da3e0aa](https://github.com/amoshydra/oktoso/commit/da3e0aaf1d21bb833a2aff5363d9669279ff16c7))

## [0.1.5](https://github.com/amoshydra/oktoso/compare/v0.1.4...v0.1.5) (2026-11-01)


### Features

* **g2:** add a persistent symbol legend ([1546b38](https://github.com/amoshydra/oktoso/commit/1546b3882850dd68f2a2c7f2abe3be45d0fa8598))
* **g2:** add classified failure and reconnect states ([ded5ecf](https://github.com/amoshydra/oktoso/commit/ded5ecfed0797e98c85bf183e2ed3159139d0e03))
* **g2:** suppress subagent attention noise and use status glyphs ([f73715b](https://github.com/amoshydra/oktoso/commit/f73715bcbac6993684ab1d5bb33743544631979c))

## [0.1.4](https://github.com/amoshydra/oktoso/compare/v0.1.3...v0.1.4) (2026-10-31)


### Features

* **g2:** add pairing, question discovery, and batch answers ([4fdf073](https://github.com/amoshydra/oktoso/commit/4fdf073dd27e874b59c9b527676e74147dd82f2c))

## [0.1.3](https://github.com/amoshydra/oktoso/compare/v0.1.2...v0.1.3) (2026-10-31)


### Bug Fixes

* replace the hardcoded default assistant model ([9e336c8](https://github.com/amoshydra/oktoso/commit/9e336c8981b4adf7818e7c96961a7d88aa393329))

## [0.1.2](https://github.com/amoshydra/oktoso/compare/v0.1.1...v0.1.2) (2026-10-31)


### Bug Fixes

* derive the CLI version from package.json ([b52db0a](https://github.com/amoshydra/oktoso/commit/b52db0ac4493ecf8169579c364571eb5f133aa8f))

## [0.1.1](https://github.com/amoshydra/oktoso/compare/v0.1.0...v0.1.1) (2026-10-31)


### Bug Fixes

* **ci:** align release workflow with npm trusted publisher ([e465905](https://github.com/amoshydra/oktoso/commit/e4659059179ba124eee3dfb0d9c0b516318b1265))
