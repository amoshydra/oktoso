import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo, Socket } from "node:net";

export type FakeProviderKind = "opencode" | "openwebui" | "hermes";

export interface FakeProviderServer {
  kind: FakeProviderKind;
  port: number;
  url: string;
  close(): Promise<void>;
  /** Force-close keep-alive and streaming sockets before `close()`. */
  closeAllConnections(): void;
}

interface FakeServerOptions {
  kind: FakeProviderKind;
  port?: number;
  host?: string;
}

interface FakeOpenCodeSession {
  id: string;
  parentID?: string;
  fork?: { sessionID: string; boundary: { type: "before" | "through"; messageID: string } };
  projectID: string;
  agent: string;
  model: { id: string; providerID: string; variant?: string };
  cost: number;
  tokens: { input: number; output: number; reasoning: number; cache: { read: number; write: number } };
  outcome?: string;
  time: {
    created: number;
    updated: number;
    busy?: number;
    idle?: number;
    viewed?: number;
  };
  title: string;
  location: { directory: string };
}

/**
 * Session metadata is anchored to process start so the 24h folder preview
 * never hides the fixtures in tests. Message and tool timestamps stay fixed
 * where tests assert their exact values.
 */
const FIXTURE_NOW = Date.now();
const FIXTURE_SESSION_CREATED = FIXTURE_NOW - 180_000;

const OPENCODE_SESSIONS: FakeOpenCodeSession[] = [
  {
    id: "ses_auth",
    projectID: "project-oktoso",
    agent: "build",
    model: { id: "claude-sonnet", providerID: "commandcode", variant: "max" },
    cost: 0.42,
    tokens: { input: 12500, output: 1200, reasoning: 800, cache: { read: 0, write: 0 } },
    outcome: "succeeded",
    time: {
      created: FIXTURE_SESSION_CREATED,
      updated: FIXTURE_SESSION_CREATED + 180_000,
      idle: FIXTURE_SESSION_CREATED + 170_000,
      viewed: FIXTURE_SESSION_CREATED + 175_000,
    },
    title: "Fix auth race in gateway",
    location: { directory: "/home/me/oktoso" },
  },
  {
    id: "ses_index",
    projectID: "project-oktoso-api",
    agent: "build",
    model: { id: "deepseek-v4.1-flash", providerID: "commandcode" },
    cost: 0.18,
    tokens: { input: 8200, output: 700, reasoning: 250, cache: { read: 0, write: 0 } },
    outcome: "succeeded",
    time: {
      created: FIXTURE_SESSION_CREATED - 1_280_000,
      updated: FIXTURE_SESSION_CREATED - 380_000,
      idle: FIXTURE_SESSION_CREATED - 390_000,
    },
    title: "Refactor session index",
    location: { directory: "/home/me/oktoso-api" },
  },
  {
    id: "ses_rust",
    projectID: "project-oktoso",
    agent: "build",
    model: { id: "claude-sonnet", providerID: "commandcode" },
    cost: 0.07,
    tokens: { input: 3900, output: 300, reasoning: 100, cache: { read: 0, write: 0 } },
    outcome: "failed",
    time: {
      created: FIXTURE_SESSION_CREATED - 9_880_000,
      updated: FIXTURE_SESSION_CREATED - 9_580_000,
      idle: FIXTURE_SESSION_CREATED - 9_590_000,
      viewed: FIXTURE_SESSION_CREATED - 9_585_000,
    },
    title: "Port hub to Rust",
    location: { directory: "/home/me/oktoso" },
  },
];
const INITIAL_OPENCODE_SESSIONS = structuredClone(OPENCODE_SESSIONS);

let fakeForkSequence = 0;

interface FakeOpenCodeShell {
  id: string;
  status: "running" | "exited" | "timeout" | "killed";
  command: string;
  cwd: string;
  shell: string;
  file: string;
  pid?: number;
  exit?: number;
  metadata: Record<string, unknown>;
  time: { started: number; completed?: number };
}

const DEFAULT_OPENCODE_SHELLS: FakeOpenCodeShell[] = [
  {
    id: "sh_fake_dev",
    status: "running",
    command: "pnpm dev",
    cwd: "/home/me/oktoso-api",
    shell: "/bin/zsh",
    file: "/tmp/sh_fake_dev.log",
    pid: 4242,
    metadata: { sessionID: "ses_index", background: true },
    time: { started: Date.now() - 72_000 },
  },
  {
    id: "sh_fake_auth",
    status: "running",
    command: "sleep 900",
    cwd: "/home/me/oktoso",
    shell: "/bin/zsh",
    file: "/tmp/sh_fake_auth.log",
    pid: 4343,
    metadata: { sessionID: "ses_auth", background: true },
    time: { started: Date.now() - 120_000 },
  },
];

const OPENCODE_SHELLS: FakeOpenCodeShell[] = structuredClone(
  DEFAULT_OPENCODE_SHELLS,
);

const OPENCODE_SHELL_OUTPUT: Record<string, string> = {
  sh_fake_dev:
    "VITE v7.1.3  ready in 412 ms\n\n  Local:   http://localhost:5173/\n  Network: http://192.0.2.10:5173/\n",
};


const FAKE_MISSING_DIRECTORY = "/home/me/worktrees/removed";

const OPENCODE_ARCHIVED_SESSIONS: FakeOpenCodeSession[] = [
  {
    ...OPENCODE_SESSIONS[0]!,
    id: "ses_archive",
    projectID: "project-archive",
    title: "Quarterly archive review",
    time: { created: 1_700_000_000_000, updated: 1_700_000_100_000 },
    location: { directory: "/home/me/archive" },
  },
  {
    ...OPENCODE_SESSIONS[0]!,
    id: "ses_workspace_missing",
    projectID: "project-oktoso",
    title: "Recover a removed checkout",
    time: {
      created: FIXTURE_SESSION_CREATED - 20_100_000,
      updated: FIXTURE_SESSION_CREATED - 20_000_000,
    },
    location: { directory: FAKE_MISSING_DIRECTORY },
  },
];

const OPENCODE_MESSAGES: Record<string, Array<Record<string, unknown>>> = {
  ses_auth: [
    {
      id: "msg_auth_user",
      type: "user",
      time: { created: 1_792_970_010_000 },
      text: "Continue with the failing test.",
      files: [],
      agents: [],
    },
    {
      id: "msg_auth_reasoning",
      type: "assistant",
      time: { created: 1_792_970_020_000, completed: 1_792_970_050_000 },
      agent: "build",
      model: { id: "claude-sonnet", providerID: "commandcode" },
      content: [
        {
          type: "reasoning",
          text: "The test is failing because two writers rotate the refresh token.",
        },
        {
          type: "tool",
          id: "tool_auth_1",
          name: "read",
          executed: true,
          state: {
            status: "completed",
            input: { path: "auth.ts" },
            content: [{ type: "text", text: "refresh token rotation" }],
            metadata: { truncated: false },
          },
          time: { created: 1_792_970_025_000, completed: 1_792_970_026_000 },
        },
        {
          type: "tool",
          id: "tool_auth_2",
          name: "shell",
          executed: true,
          state: {
            status: "error",
            input: { command: "pnpm test auth" },
            content: [
              {
                type: "text",
                text: "> vitest run auth\n\n ✓ auth.test.ts (34 tests)\n × rotates the token once\n\nAssertionError: expected 2 to be 1\n  at auth.test.ts:84:24",
              },
            ],
            metadata: { exit: 1, truncated: false },
          },
          time: { created: 1_792_970_027_000, completed: 1_792_970_028_400 },
        },
        {
          type: "tool",
          id: "tool_auth_3",
          name: "write",
          executed: true,
          state: {
            status: "completed",
            input: {
              filePath: "notes/plan.md",
              content:
                "# Auth race plan\n\n- narrow the double refresh\n- rotate once per request window\n- keep the old token until both writers finish\n",
            },
            content: [{ type: "text", text: "Wrote 126 bytes to notes/plan.md" }],
            metadata: { truncated: false },
          },
          time: { created: 1_792_970_030_000, completed: 1_792_970_031_000 },
        },
        {
          type: "tool",
          id: "tool_auth_edit",
          name: "edit",
          executed: true,
          state: {
            status: "completed",
            input: {
              filePath: "auth.ts",
              oldString: "const token = rotate();\nreturn token;",
              newString: "const token = rotateOnce();\nreturn token;",
            },
            content: [{ type: "text", text: "Edited auth.ts" }],
            metadata: {
              files: [
                {
                  path: "auth.ts",
                  patch: "@@ -1,2 +1,2 @@\n-const token = rotate();\n+const token = rotateOnce();\n return token;",
                },
              ],
            },
          },
          time: { created: 1_792_970_031_100, completed: 1_792_970_031_800 },
        },
        {
          type: "tool",
          id: "tool_auth_4",
          name: "execute",
          executed: true,
          state: {
            status: "completed",
            input: {
              code: 'const page = await tools["browser"].new_page({ url: "http://127.0.0.1:5175/" });\nreturn page;',
            },
            content: [
              {
                type: "text",
                text: "## Pages\n1: about:blank\n2: Oktoso (http://127.0.0.1:5175/) [selected]",
              },
            ],
            metadata: { toolCalls: [{ tool: "browser.new_page", status: "completed" }] },
          },
          time: { created: 1_792_970_032_000, completed: 1_792_970_032_576 },
        },
        {
          type: "tool",
          id: "tool_auth_5",
          name: "subagent",
          executed: true,
          state: {
            status: "running",
            input: {
              agent: "general",
              description: "Check the refresh fix",
              background: true,
              prompt: "Review the token rotation change and report regressions.",
            },
            metadata: { sessionID: "ses_child_demo", status: "running" },
          },
          time: { created: 1_792_970_033_000 },
        },
      ],
    },
    {
      id: "msg_auth_answer",
      type: "assistant",
      time: { created: 1_792_970_060_000, completed: 1_792_970_080_000 },
      agent: "build",
      model: { id: "claude-sonnet", providerID: "commandcode" },
      content: [
        {
          type: "text",
          text: "The failing test is in auth.test.ts. I am narrowing it to the double-refresh case. I sketched the race in `plots/chart.png`, wrote the write-up to `reports/report.html`, and recorded it in `clips/race.mp4`. Should I continue with the double-refresh case?",
        },
        {
          type: "file",
          name: "auth-race.png",
          mimeType: "image/png",
          url: "/api/files/auth-race.png",
        },
        {
          type: "file",
          name: "notes.txt",
          mimeType: "text/plain",
          url: "/api/files/notes.txt",
        },
        {
          type: "file",
          name: "race.mp4",
          mimeType: "video/mp4",
          url: "clips/race.mp4",
        },
      ],
    },
    {
      id: "msg_auth_idle",
      type: "idle",
      time: { created: 1_792_970_090_000 },
      outcome: "succeeded",
    },
  ],
  ses_index: [
    {
      id: "msg_index_user",
      type: "user",
      time: { created: 1_792_968_010_000 },
      text: "Refactor the session index to reconcile by native session ID.",
      files: [],
      agents: [],
    },
    {
      id: "msg_index_compaction",
      type: "compaction",
      time: { created: 1_792_968_015_000 },
      reason: "auto",
      status: "completed",
      summary:
        "## Objective\n\nReconcile sessions by native ID.\n\n- keep the cache key stable\n- drop the legacy cursor\n- keep forks addressable",
      tokens: { input: 853_721, output: 1829, reasoning: 1497 },
      cost: 0.13,
      model: { id: "deepseek-v4.1-flash", providerID: "commandcode" },
    },
    {
      id: "msg_index_answer",
      type: "assistant",
      time: { created: 1_792_968_020_000, completed: 1_792_968_050_000 },
      agent: "build",
      model: { id: "deepseek-v4.1-flash", providerID: "commandcode" },
      content: [
        { type: "text", text: "The index now reconciles by native session ID." },
      ],
    },
    {
      id: "msg_index_shell",
      type: "shell",
      time: { created: 1_792_968_060_000, completed: 1_792_968_061_400 },
      shellID: "sh_fake_build",
      command: "pnpm build",
      status: "exited",
      exit: 0,
      metadata: { background: true },
      output: {
        output: "built in 1.4s",
        cursor: 14,
        size: 14,
        truncated: false,
      },
    },
    {
      id: "msg_index_shell_live",
      type: "shell",
      // Recent so a demo shows minutes, not decades.
      time: { created: Date.now() - 72_000 },
      shellID: "sh_fake_dev",
      command: "pnpm dev",
      status: "running",
      metadata: { background: true },
      output: {
        output: "listening on 5173",
        cursor: 19,
        size: 19,
        truncated: false,
      },
    },
  ],
  ses_rust: [
    {
      id: "msg_rust_user",
      type: "user",
      time: { created: 1_792_960_010_000 },
      text: "Port the hub to Rust.",
      files: [],
      agents: [],
    },
    {
      id: "msg_rust_error",
      type: "assistant",
      time: { created: 1_792_960_020_000, completed: 1_792_960_040_000 },
      agent: "build",
      model: { id: "claude-sonnet", providerID: "commandcode" },
      content: [
        { type: "text", text: "SSE parser fails on a comment frame. What should I name the replacement branch?" },
      ],
      error: { type: "Error", message: "SSE parser fails on a comment frame." },
    },
  ],
};

let fakePermission: Record<string, unknown> | undefined = {
  id: "per_1",
  sessionID: "ses_auth",
  action: "shell",
  resources: ["git push origin main"],
  message: "Allow the agent to push the branch?",
};

let fakeForm: Record<string, unknown> | undefined = {
  id: "frm_1",
  sessionID: "ses_index",
  title: "Choose the next model",
  description: "Which model should the next turn use?",
  fields: [
    {
      key: "model",
      title: "Model",
      type: "string",
      required: true,
      options: [
        { value: "claude-sonnet", label: "Claude Sonnet" },
        { value: "deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash" },
      ],
    },
    {
      key: "remember",
      title: "Remember this choice",
      type: "boolean",
      required: false,
    },
  ],
};

const FAKE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

/** One second of generated test video, so media previews have real bytes. */
const FAKE_MP4 = Buffer.from(
  "AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAOybW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAt10cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAKAAAABaAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAIAAABAAAAAAJVbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAKABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAACAG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAcBzdGJsAAAAwHN0c2QAAAAAAAAAAQAAALBhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAKAAWgBIAAAASAAAAAAAAAABFExhdmM2My4xLjEwMiBsaWJ4MjY0AAAAAAAAAAAAAAAAGP//AAAANmF2Y0MBZAAK/+EAGWdkAAqs2UKN+TARAAADAAEAAAMAFA8SJZYBAAZo6+PLIsD9+PgAAAAAEHBhc3AAAAABAAAAAQAAABRidHJ0AAAAAAAAbmAAAAAAAAAAGHN0dHMAAAAAAAAAAQAAAAoAAAQAAAAAFHN0c3MAAAAAAAAAAQAAAAEAAABgY3R0cwAAAAAAAAAKAAAAAQAACAAAAAABAAAUAAAAAAEAAAgAAAAAAQAAAAAAAAABAAAEAAAAAAEAABQAAAAAAQAACAAAAAABAAAAAAAAAAEAAAQAAAAAAQAACAAAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAoAAAABAAAAPHN0c3oAAAAAAAAAAAAAAAoAAAkrAAABvwAAAD0AAAAXAAAAGQAAAYgAAABTAAAAGwAAABsAAABkAAAAFHN0Y28AAAAAAAAAAQAAA+IAAABhdWR0YQAAAFltZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAACxpbHN0AAAAJKl0b28AAAAcZGF0YQAAAAEAAAAATGF2ZjYzLjEuMTAyAAAACGZyZWUAAA3UbWRhdAAAAq4GBf//qtxF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjUgcjMyMjIgYjM1NjA1YSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjUgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0xIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDM6MHgxMTMgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTEgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0zIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MyBiX3B5cmFtaWQ9MiBiX2FkYXB0PTEgYl9iaWFzPTAgZGlyZWN0PTEgd2VpZ2h0Yj0xIG9wZW5fZ29wPTAgd2VpZ2h0cD0yIGtleWludD0yNTAga2V5aW50X21pbj0xMCBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTQwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MjMuMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAABnVliIQAEf/+94gfMstvmCsfGVuCcQA4xJm6RyG0k5oqRdM/esR6ywOBzmjGTfQwaZKxVUCQhTWLZaQ3MkRx/5TVwoeXYx/WFSPE7BwNr2R2z8GcvijkQ4yxg2lszO2Hy8WX6zzm56bkj0+pCfllLeBim3GOR7z0uUVRK2zEwxAzpXY6CJya0H9Xn1Nj8O8WnpHw8Nys90eI20dQ1Tj+C11XKh7xhPlYIdVLSiLRfrLuN+Xc7/vZR/uchfrk8ee/D94quW6b/7kN2e3RErd/qmKSGOCbXZ92nsc0SPD0rkqLCb/qwtj4Qiueg2DRTXjfEIsEBo27jOkaz0iDUADC2MppTM1ioKZU3sOfCdIOx1yP21hqKRUoE2KdZkf3ZrUmDLDSoz8HxgnHDGH4L5sCrW/lswKaWqvQi/ORsG9NjU6B2ob3og7g8uyMAs9XHdiveOy5OxOdWXOn+yS36PRqUft3/BeeWqa/kvvDYW+Mt6HHNE+jj2Syi32mqZpHAH2/QqBLwfbzvGqO/0PA2R7m66ppw1OIFT3BArOgzy0N4hxPvS8QgjXU7/ydq143psJQQ5Ct7S5QCtOLjYkIRRGA4jhdustquxAj8jBBP3WHJdb9C3X2a4AOPOaEQoPruU90k+zhnTdO5fEZjMLIupYbnEvTtRlCT72dV2Ce74xN1uWZ3JBgY7/fpmus57G5c1Bl4JL8zWN1KC6ry+AEh+PL8t+NpuBvnsrWylga8H7+iE8hhjLCKk+3SwamS6G/QI6ukJXI4gOtumPP86JUjG1XwMqSnBIuh+gd3LpImwkINr8Gsuwx9cf7Mx5gsrQ0NjVYRlCtxpv6mmipNSICH00tLoZYglrsqndiHaV41YtwTiFJvJcZRvSABzYlOExBmfK0luAjSLMWrlYH17mKmlcGbPiIIP4JMpkUqDX+1yaQ3MxsVyqhSPpVmsXjlELIwAGexf5ZL6Zk9y+jz8jyCZkf0OIlLLC5vjoT3TkjhANRCCcbNVm5+YnFplKVaFfcOOOyHwwvn7Y/rtwlZqD9ij3sVxNXyQHU8qFNL6hsH1uXK3qa30E5Km/4SoO/c77AWe7gmA9qBJiP3qqt3aWVKNTxOQbjt0RH4dPsjFXQ0dS5hh6Cg9or+2FY5ymahkHejE++jTtwcryMI6RIN1hJtkUKCl/sYo2UKNryekRjKNBPEw1hn0d6tL283JN5pyVMaWPUsqirwvsV+qBzZK3stgA4J4eMnjd7XJI/JQyqPVvOm2gUCd6FkKElLrVe03p2hzcnTEybvPEm+Vp70PqIkPMOhYZYyknEk2ItrWm7QHUFe+kG0TzRpH0qs3F3HTmKu4OT4mPfonFyDE8XSjsPGiycQXEx/yHVDvm5I09j7t4QKwZCSHLleanDYoF4iqsHNpeoY46U34z0NUv4YRTLfNLDO7ccff8cmmtQ88bxr4CFL9jFeb87hZQQSeCLoqg+vhKF2IUYasj5fXweoGefKb+a68EuIHbyli4A7Q7Frpda6gBTovz+5RTsHGLAe4DTn+3DXqM1OMd/uqLtC9yrWAYKA0cFofDrc84Tah3CCzCSTgZE+TLqhf3IyNe4XhswzR7ZK6bHFJHSdqGBMUAW1TjdHrTmaVrpVawTODrjXLpecabRrpGUi3M2PFNh/D1XO9/Ypu+8c8NQ51OV0e8KqIlC06p1l5sdxh6qHgtvDC/e6JFM1zPw1ZyQzG5t0dFv5zm5NIzSx+vNn2/TUc42BFMbHeTU5NdvJ6cXnc6RZ7TGSSUV69Z4L4Sg+v63zrLCsKkJTIja9g+N3Otj26bP242iPg44rZOIdkkWuYhcjV0GoMD6+fJNz7WzHt0k1JhA7/7VJdx9VY9jstaOIWukd+esHH1VWkZf2EBEOp/D/COIQdAc1rQJRZ+YuW1XsywtkW657Yj/ntR4A2KY+U67GS5NOnnqCrPe61e8G1Lvz9BJYhqwUigRqEkIH71G48MsfmZ7KOqDlj7KoRacl5LvLpvPrICaShzgXcROgfn2REvgLw6ssNth1Q65EeVJXAro7ybNjsIWTHnLfU6sywHZwwBxAm6t35u9ht5s+dfKrlvf+xfdPmpb8pT0Rf4iwZYO9q75qFbqZFFvOPB4porULzAPdo2iqRkL3CWpMC/6cyNSQBsVuACc4+oykjFomEkOOKrv/sIWUZtYO/loTq2hzheZwyuwsoOJGP8AAAG7QZokbEEP/qpV/Q+AAS1dp4NJrT3lpd7KU1/YHcZayUZBSnPktGPIcj/nrGBD3iCY6lcNLNDLVxPoZcFH66tVcC2F9KFNvaCt+RnjBPevzc1zWCmcFJwlrOZnplriZPcPh0hd9KbtDCbIPs7YuPD6qpB9jtNPxP7qln6qSt452qbbNg4ZezAXXPhyNUG/d2k3e5sHMDOnymp9rwvyoDmFb0bVqXt8sfTBmhZ+gYk1m9Lx3Wazajl/CWCtDqqsHgk+QPxZR3F+IGHPFPs8dn1KGVFfBlmY84yCe0j0EoBD153GeWyRDdIaSHRmA7x7li6XhPUA+2AsCIo0StqIyk4AtM7QLuPo8O9G8lSE9XVw9J3vSpHZsEyZjRWOKfqhg/Q7CklcxUyQYr1Rf0DvTaG3+RlHSDklIzzUSm89E2ltaLgBa6u2DXbnX7HMqJuELF6CtzV/SQnXw1ZqWb1k+j6eg1qOEdk2iweTQUEA618+xbCrVSCMZAesJaVBfCIPD19EwMEgkRuh4nX1L9mqywgLvOyv+u5mAzfsZvAAU/u6nM0cqSJCe3kPFP0Cr8TvYEGYwCWbB4S/Do3B9twAAAA5QZ5CeId/BCms4/QZ3QYf9VP8AAlPcqfFOHbt93vxXLDecGp4S14+HXnOInbLOVxv4aOXKMqKHjSRAAAAEwGeYXRDfwWXrEG2/o3VJVGuxJgAAAAVAZ5jakN/BPjcj2+L6MBEDKAO9VGRAAABhEGaaEmoQWiZTAh3//6plhPsjuLpC4Op2n40Bhq05QAXuP7g+tFo+fyc/2JQhk4GAbFwECfAAFDWDrB8/KA8J6AVBIMttk4t1v5Q+PdM+GJtfGd4hTALN7vxS/z/H9hzo2jhGYXhDtXaoQpySl5vEc6yBSFZ4/PjeoKyj8yc7MUrFf+vFc7y753GjZOVokvV/9ZefMQRU28Djb8+5WhAMbx829MypaCXstnORkRQynxu53nP0IIX/yaama7Ts8E2PFSXTF9OfkKDkYaHylZXBiye0arbzdpWmocxPwUFE+GdJXBRtJl7+P0X/ha+4SFv8oVHvlTiCr2UwNeh343ykY4uAE/ehbbJipaVXYI2auqUNWHPuvyG07Qs6CGk3+7CHvHumsOlsW7WRFOyXKz/c25AivtuejuNcPzrHV+XcK8mTqg7SzWYuYFfaXUQ27JD6HXxp/GPkqRI5+K41bY9ECyk/s6YrkUtWlsdJCZhu3O9dlYRJM582Fp104K9fhmuSrwYYqcAAABPQZ6GRREsO/8BTHqYXg09+VG2rw6uM08mDLIqdheSf4gBWLwcJzh17EOxzJHPCH1pzGNF5tDHrKK/QRQK/ow6LrxRJV9SEclLwDm77+kzvQAAABcBnqV0Q38BzQnGXZq8T/7p86iXPgb5wQAAABcBnqdqQ38Bzfso32I65+H4zH/wy6gX2AAAAGBBmqlJqEFsmUwIb//+p4QmmRrd0qKIpMxABzp4ky9ohP/oitys3OYMT+Nm31ZlePvcJfT8tMon0jhaPzTjEpgw4UWTtTmBGWs/oWauuengC64ANU4Eqm+wpeA7DN3WqWA=",
  "base64",
);

/** Session-directory files served by the fake `/api/fs/read/` endpoint. */
const FAKE_FILES: Record<string, { type: string; body: string | Buffer }> = {
  "/home/me/oktoso/notes/plan.md": {
    type: "text/markdown",
    body: "# Plan\n\n- book the train\n- pack layers\n",
  },
  "/home/me/oktoso/auth.ts": {
    type: "text/plain",
    body: "export const token = 'fake';\n",
  },
  "/home/me/oktoso/src/auth.ts": {
    type: "text/plain",
    body: "export const nestedToken = 'fake';\n",
  },
  "/home/me/oktoso/src/status.ts": {
    type: "text/plain",
    body: "export const status = 'src';\n",
  },
  "/home/me/oktoso/tests/status.ts": {
    type: "text/plain",
    body: "export const status = 'tests';\n",
  },
  "/home/me/oktoso/plots/chart.png": {
    type: "image/png",
    body: FAKE_PNG,
  },
  "/home/me/oktoso/reports/report.html": {
    type: "text/html",
    body: '<!doctype html><title>Report</title><link rel="stylesheet" href="/assets/app.css"><h1 id="report-title">Fake report</h1><script type="module" src="/assets/app.js"></script>',
  },
  "/home/me/oktoso/reports/assets/app.css": {
    type: "text/css",
    body: 'body { background: url(/assets/bg.png); }',
  },
  "/home/me/oktoso/reports/assets/app.js": {
    type: "text/javascript",
    body: 'document.getElementById("report-title").textContent = "Scripted report";',
  },
  "/home/me/oktoso/clips/race.mp4": {
    type: "video/mp4",
    body: FAKE_MP4,
  },
};
for (let index = 0; index < 10; index += 1) {
  FAKE_FILES[`/home/me/oktoso/m${index}/common.ts`] = {
    type: "text/plain",
    body: `export const common = 'm${index}';\n`,
  };
}

OPENCODE_MESSAGES["ses_child_demo"] = [];
OPENCODE_MESSAGES["ses_workspace_missing"] = [
  {
    id: "msg_missing_user",
    type: "user",
    time: { created: 1_792_950_010_000 },
    text: "Finish the auth cleanup and run the regression test.",
    files: [],
    agents: [],
  },
  {
    id: "msg_missing_assistant",
    type: "assistant",
    time: { created: 1_792_950_020_000, completed: 1_792_950_030_000 },
    agent: "build",
    model: { id: "claude-sonnet", providerID: "commandcode" },
    content: [
      {
        type: "text",
        text: "The worktree was removed before the final test run. The transcript is intact.",
      },
    ],
  },
];

interface FakeOpenCodeInboxItem {
  id: string;
  type: string;
  delivery: "steer" | "queue";
  time: { created: number };
  payload: {
    text: string;
    description?: string;
    metadata?: Record<string, unknown>;
  };
}

const OPENCODE_INBOX: Record<string, FakeOpenCodeInboxItem[]> = {};

const OPENCODE_REVERTS: Record<
  string,
  { messageID: string; files: Array<Record<string, unknown>> }
> = {};

const INITIAL_OPENCODE_MESSAGES = structuredClone(OPENCODE_MESSAGES);
const INITIAL_PERMISSION = structuredClone(fakePermission);
const INITIAL_FORM = structuredClone(fakeForm);

interface FakeHermesSession {
  id: string;
  title: string;
  source: string;
  model: string;
  started_at: number;
  ended_at: number | null;
  end_reason: string | null;
  last_active: number;
  preview: string;
  message_count: number;
  parent_session_id: string | null;
  pinned: boolean;
  archived: boolean;
  hidden: boolean;
  input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: number;
  actual_cost_usd: number | null;
}

interface FakeHermesMessage {
  id: number;
  session_id: string;
  role: string;
  content: string | null;
  timestamp: number;
  finish_reason: string | null;
  tool_calls: Array<Record<string, unknown>> | null;
  tool_name: string | null;
  tool_call_id: string | null;
  display_kind: string | null;
}

interface FakeHermesEvent {
  seq: number;
  name: string;
  data: unknown;
}

interface FakeHermesRun {
  id: string;
  session_id: string;
  status: string;
  created_at: number;
  updated_at: number;
  message: string;
  message_id: string;
  approval?: Record<string, unknown>;
  clarifyPrompt?: Record<string, unknown>;
  response?: ServerResponse;
  seq: number;
  events: FakeHermesEvent[];
  finished: boolean;
}

const HERMES_SESSIONS = new Map<string, FakeHermesSession>();
const HERMES_MESSAGES: Record<string, FakeHermesMessage[]> = {};
const HERMES_RUNS = new Map<string, FakeHermesRun>();
let hermesSequence = 0;

function seedHermes(): void {
  HERMES_SESSIONS.clear();
  HERMES_RUNS.clear();
  hermesSequence = 0;
  for (const key of Object.keys(HERMES_MESSAGES)) delete HERMES_MESSAGES[key];
  const now = Math.floor(Date.now() / 1000);
  const sessions: FakeHermesSession[] = [
    {
      id: "hs_ops",
      title: "Deploy the collector to the Pi",
      source: "api_server",
      model: "hermes-local",
      started_at: now - 3_600,
      ended_at: null,
      end_reason: null,
      last_active: now - 120,
      preview: "Deploy the collector to the Pi and check the service.",
      message_count: 2,
      parent_session_id: null,
      pinned: false,
      archived: false,
      hidden: false,
      input_tokens: 12_640,
      output_tokens: 9,
      estimated_cost_usd: 0.01,
      actual_cost_usd: null,
    },
    {
      id: "hs_review",
      title: "Review the release notes",
      source: "api_server",
      model: "hermes-local",
      started_at: now - 86_400,
      ended_at: null,
      end_reason: null,
      last_active: now - 7_200,
      preview: "Summarize the release notes.",
      message_count: 2,
      parent_session_id: null,
      pinned: false,
      archived: false,
      hidden: false,
      input_tokens: 4_800,
      output_tokens: 12,
      estimated_cost_usd: 0.0,
      actual_cost_usd: null,
    },
  ];
  for (const session of sessions) HERMES_SESSIONS.set(session.id, session);
  HERMES_MESSAGES.hs_ops = [
    {
      id: 1,
      session_id: "hs_ops",
      role: "session_meta",
      content: null,
      timestamp: now - 3_600,
      finish_reason: null,
      tool_calls: null,
      tool_name: null,
      tool_call_id: null,
      display_kind: null,
    },
    {
      id: 2,
      session_id: "hs_ops",
      role: "user",
      content: "Deploy the collector to the Pi and check the service.",
      timestamp: now - 3_500,
      finish_reason: "stop",
      tool_calls: null,
      tool_name: null,
      tool_call_id: null,
      display_kind: null,
    },
    {
      id: 3,
      session_id: "hs_ops",
      role: "assistant",
      content: "The collector is installed. I still need approval to restart the service.",
      timestamp: now - 3_480,
      finish_reason: "stop",
      tool_calls: null,
      tool_name: null,
      tool_call_id: null,
      display_kind: null,
    },
  ];
  HERMES_MESSAGES.hs_review = [
    {
      id: 4,
      session_id: "hs_review",
      role: "user",
      content: "Summarize the release notes.",
      timestamp: now - 7_300,
      finish_reason: "stop",
      tool_calls: null,
      tool_name: null,
      tool_call_id: null,
      display_kind: null,
    },
    {
      id: 5,
      session_id: "hs_review",
      role: "assistant",
      content: "Three fixes and one breaking change.",
      timestamp: now - 7_280,
      finish_reason: "stop",
      tool_calls: null,
      tool_name: null,
      tool_call_id: null,
      display_kind: null,
    },
  ];
  hermesSequence = 10;
}

seedHermes();

function writeHermesEvent(
  response: ServerResponse,
  entry: FakeHermesEvent,
): void {
  // Run-event frames carry the event name in the payload, not an SSE `event:`
  // line, and the sequence as both `id:` and `seq`.
  const payload =
    entry.data && typeof entry.data === "object"
      ? { ...(entry.data as Record<string, unknown>), event: entry.name, seq: entry.seq }
      : { event: entry.name, seq: entry.seq, data: entry.data };
  response.write(`id: ${entry.seq}\ndata: ${JSON.stringify(payload)}\n\n`);
}

function hermesPendingControls(run: FakeHermesRun): Array<Record<string, unknown>> {
  if (run.status === "waiting_for_approval" && run.approval) {
    return [
      {
        kind: "approval",
        prompt_id: run.approval.request_id,
        execution_generation: 1,
        question:
          typeof run.approval.description === "string"
            ? run.approval.description
            : "Hermes needs approval",
        choices: run.approval.choices,
        multi_select: false,
      },
    ];
  }
  if (run.status === "running" && run.clarifyPrompt) {
    return [run.clarifyPrompt];
  }
  return [];
}

function emitHermesEvent(
  run: FakeHermesRun,
  name: string,
  data: unknown,
): void {
  run.seq += 1;
  const entry: FakeHermesEvent = { seq: run.seq, name, data };
  run.events.push(entry);
  if (run.response) writeHermesEvent(run.response, entry);
}

function createHermesRun(
  session: FakeHermesSession,
  text: string,
): FakeHermesRun {
  hermesSequence += 1;
  const now = Date.now() / 1000;
  const run: FakeHermesRun = {
    id: `run_${hermesSequence}`,
    session_id: session.id,
    status: "queued",
    created_at: now,
    updated_at: now,
    message: text,
    message_id: `msg_${hermesSequence}`,
    seq: 0,
    events: [],
    finished: false,
  };
  HERMES_RUNS.set(run.id, run);
  (HERMES_MESSAGES[session.id] ??= []).push({
    id: hermesSequence * 10 + 1,
    session_id: session.id,
    role: "user",
    content: text,
    timestamp: now,
    finish_reason: "stop",
    tool_calls: null,
    tool_name: null,
    tool_call_id: null,
    display_kind: null,
  });
  session.preview = text.slice(0, 160);
  session.last_active = now;
  return run;
}

function finishHermesRun(
  run: FakeHermesRun,
  content: string,
  status: "completed" | "cancelled",
): void {
  const now = Date.now() / 1000;
  run.status = status;
  run.updated_at = now;
  run.clarifyPrompt = undefined;
  if (content) {
    (HERMES_MESSAGES[run.session_id] ??= []).push({
      id: hermesSequence * 10 + 2,
      session_id: run.session_id,
      role: "assistant",
      content,
      timestamp: now,
      finish_reason: "stop",
      tool_calls: null,
      tool_name: null,
      tool_call_id: null,
      display_kind: null,
    });
  }
  const session = HERMES_SESSIONS.get(run.session_id);
  if (session) session.last_active = now;
  if (content) {
    emitHermesEvent(run, "assistant.completed", {
      session_id: run.session_id,
      message_id: run.message_id,
      content,
      completed: true,
      partial: false,
      interrupted: false,
      runtime: {},
    });
  }
  emitHermesEvent(
    run,
    status === "cancelled" ? "run.cancelled" : "run.completed",
    {
      session_id: run.session_id,
      message_id: run.message_id,
      completed: status === "completed",
      partial: false,
      interrupted: status === "cancelled",
      messages: [],
      usage: {},
      runtime: {},
    },
  );
  emitHermesEvent(run, "done", {});
  run.finished = true;
  const response = run.response;
  run.response = undefined;
  if (response) response.end();
}

function streamHermesRun(
  run: FakeHermesRun,
  response: ServerResponse,
  since = 0,
): void {
  response.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });

  // Replay from the last event id when a client reconnects.
  if (since > 0 || run.seq > 0) {
    for (const entry of run.events) {
      if (entry.seq > since) writeHermesEvent(response, entry);
    }
    run.response = run.finished ? undefined : response;
    if (run.finished) response.end();
    return;
  }

  run.response = response;
  run.status = "running";
  run.updated_at = Date.now() / 1000;
  emitHermesEvent(run, "run.started", {
    user_message: { role: "user", content: run.message },
    runtime: {},
  });
  emitHermesEvent(run, "message.started", {
    message: { id: run.message_id, role: "assistant" },
  });

  if (/approve|deploy|restart|delete/i.test(run.message)) {
    run.status = "waiting_for_approval";
    run.approval = {
      request_id: `req_${run.id}`,
      tool_name: "terminal",
      command: `deploy --restart ${run.message}`,
      description: "Restart the collector service",
      choices: ["once", "session", "deny"],
    };
    emitHermesEvent(run, "approval.request", {
      event: "approval.request",
      run_id: run.id,
      timestamp: Date.now() / 1000,
      message_id: run.message_id,
      ...run.approval,
    });
    return;
  }

  if (/which|choose|ask/i.test(run.message)) {
    // A pending clarify alone leaves the run running; only approvals set
    // waiting_for_approval.
    run.status = "running";
    run.clarifyPrompt = {
      kind: "clarify",
      prompt_id: `prompt_${run.id}`,
      execution_generation: 1,
      question: "Which target should Hermes use?",
      choices: ["pi-1", "pi-2"],
      multi_select: false,
      timeout_s: 300,
    };
    return;
  }

  const reply = `Fake Hermes reply: ${run.message}`;
  const words = reply.split(" ");
  let index = 0;
  const push = () => {
    if (index < words.length) {
      emitHermesEvent(run, "assistant.delta", {
        message_id: run.message_id,
        delta: (index === 0 ? "" : " ") + words[index],
      });
      index += 1;
      setTimeout(push, 5);
      return;
    }
    finishHermesRun(run, reply, "completed");
  };
  setTimeout(push, 5);
}

export function resetFakeProviderState(): void {
  seedHermes();
  OPENCODE_SESSIONS.splice(
    0,
    OPENCODE_SESSIONS.length,
    ...structuredClone(INITIAL_OPENCODE_SESSIONS),
  );
  for (const key of Object.keys(OWUI_CHATS)) OWUI_CHATS.delete(key);
  for (const [key, chat] of INITIAL_OWUI_CHATS) {
    OWUI_CHATS.set(key, structuredClone(chat));
  }
  for (const key of Object.keys(OPENCODE_MESSAGES)) {
    delete OPENCODE_MESSAGES[key];
  }
  for (const [key, messages] of Object.entries(INITIAL_OPENCODE_MESSAGES)) {
    OPENCODE_MESSAGES[key] = structuredClone(messages);
  }
  for (const key of Object.keys(OPENCODE_INBOX)) {
    delete OPENCODE_INBOX[key];
  }
  for (const key of Object.keys(OPENCODE_REVERTS)) {
    delete OPENCODE_REVERTS[key];
  }
  OPENCODE_SHELLS.splice(
    0,
    OPENCODE_SHELLS.length,
    ...structuredClone(DEFAULT_OPENCODE_SHELLS),
  );
  const missingSession = OPENCODE_ARCHIVED_SESSIONS.find(
    (session) => session.id === "ses_workspace_missing",
  );
  if (missingSession) missingSession.location.directory = FAKE_MISSING_DIRECTORY;
  fakePermission = structuredClone(INITIAL_PERMISSION);
  fakeForm = structuredClone(INITIAL_FORM);
}

interface FakeOwuiMessage {
  id: string;
  role: string;
  content: string;
  parentId: string | null;
  childrenIds: string[];
  timestamp: number;
  model?: string;
  models?: string[];
  files?: unknown[];
  done?: boolean;
  error?: unknown;
}

interface FakeOwuiChat {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
  last_read_at: number;
  active: boolean;
  folder_id?: string | null;
  chat: {
    title: string;
    models: string[];
    history: {
      currentId: string | null;
      messages: Record<string, FakeOwuiMessage>;
    };
  };
}

function makeFakeOwuiChat(options: {
  id: string;
  title: string;
  assistantContent: string;
  error?: unknown;
  folder_id?: string;
}): FakeOwuiChat {
  const now = Math.floor(Date.now() / 1000);
  const userID = `${options.id}-user`;
  const assistantID = `${options.id}-assistant`;
  return {
    id: options.id,
    title: options.title,
    created_at: now - 120,
    updated_at: now,
    last_read_at: 0,
    active: false,
    folder_id: options.folder_id ?? null,
    chat: {
      title: options.title,
      models: ["fake-model"],
      history: {
        currentId: assistantID,
        messages: {
          [userID]: {
            id: userID,
            role: "user",
            content: `Hello from ${options.title}`,
            parentId: null,
            childrenIds: [assistantID],
            timestamp: now - 2,
          },
          [assistantID]: {
            id: assistantID,
            role: "assistant",
            content: options.assistantContent,
            parentId: userID,
            childrenIds: [],
            timestamp: now - 1,
            model: "fake-model",
            done: options.error ? false : true,
            ...(options.error ? { error: options.error } : {}),
          },
        },
      },
    },
  };
}

function makeFakeOwuiBranchChat(): FakeOwuiChat {
  const now = Math.floor(Date.now() / 1000);
  const user = "branch-user";
  const first = "branch-assistant-1";
  const second = "branch-assistant-2";
  const followFirst = "branch-follow-1";
  const answerFirst = "branch-answer-1";
  const followSecond = "branch-follow-2";
  const answerSecond = "branch-answer-2";
  return {
    id: "chat_fake_branches",
    title: "Fake Open WebUI branches",
    created_at: now - 300,
    updated_at: now,
    last_read_at: 0,
    active: false,
    folder_id: "folder_deep",
    chat: {
      title: "Fake Open WebUI branches",
      models: ["fake-model"],
      history: {
        currentId: answerSecond,
        messages: {
          [user]: {
            id: user,
            role: "user",
            content: "Show me two alternatives.",
            parentId: null,
            childrenIds: [first, second],
            timestamp: now - 7,
          },
          [first]: {
            id: first,
            role: "assistant",
            content: "Alternative one.",
            parentId: user,
            childrenIds: [followFirst],
            timestamp: now - 6,
            model: "fake-model",
            done: true,
          },
          [followFirst]: {
            id: followFirst,
            role: "user",
            content: "Continue alternative one.",
            parentId: first,
            childrenIds: [answerFirst],
            timestamp: now - 5,
            models: ["fake-model"],
            files: [],
          },
          [answerFirst]: {
            id: answerFirst,
            role: "assistant",
            content: "Answer one.",
            parentId: followFirst,
            childrenIds: [],
            timestamp: now - 4,
            model: "fake-model",
            done: true,
          },
          [second]: {
            id: second,
            role: "assistant",
            content: "Alternative two.",
            parentId: user,
            childrenIds: [followSecond],
            timestamp: now - 3,
            model: "fake-model",
            done: true,
          },
          [followSecond]: {
            id: followSecond,
            role: "user",
            content: "Continue alternative two.",
            parentId: second,
            childrenIds: [answerSecond],
            timestamp: now - 2,
            models: ["fake-model"],
            files: [],
          },
          [answerSecond]: {
            id: answerSecond,
            role: "assistant",
            content: "Answer two.",
            parentId: followSecond,
            childrenIds: [],
            timestamp: now - 1,
            model: "fake-model",
            done: true,
          },
        },
      },
    },
  };
}

const OWUI_FOLDERS = [
  { id: "folder_research", name: "Research", parent_id: null },
  { id: "folder_deep", name: "Deep Research", parent_id: "folder_research" },
];

const OWUI_CHATS = new Map<string, FakeOwuiChat>([
  ["chat_fake_branches", makeFakeOwuiBranchChat()],
  [
    "chat_fake_openwebui",
    makeFakeOwuiChat({
      id: "chat_fake_openwebui",
      title: "Fake Open WebUI chat",
      assistantContent: "Fake Open WebUI reply.",
      folder_id: "folder_research",
    }),
  ],
  [
    "chat_fake_error",
    makeFakeOwuiChat({
      id: "chat_fake_error",
      title: "Fake Open WebUI failed chat",
      assistantContent: "",
      error: { message: "Fake model failure" },
    }),
  ],
]);
const INITIAL_OWUI_CHATS = [...OWUI_CHATS.entries()].map(
  ([key, chat]) => [key, structuredClone(chat)] as const,
);

function owuiSummary(chat: FakeOwuiChat): Record<string, unknown> {
  return {
    id: chat.id,
    title: chat.title,
    updated_at: chat.updated_at,
    created_at: chat.created_at,
    last_read_at: chat.last_read_at,
    snippet: null,
    active: chat.active,
  };
}

function sortedOwuiChats(): FakeOwuiChat[] {
  return [...OWUI_CHATS.values()].sort(
    (left, right) => right.updated_at - left.updated_at,
  );
}

const fakeEventClients = new Set<ServerResponse>();

function broadcastEvent(type: string, data: unknown): void {
  const payload = `data: ${JSON.stringify({
    id: `evt_${Date.now().toString(36)}`,
    type,
    properties: data,
  })}\n\n`;
  for (const response of fakeEventClients) response.write(payload);
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  response.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(payload));
}

/**
 * Serve a fake file the way a real provider does: the size is declared, and a
 * single `bytes` range is answered with `206` and `Content-Range`.
 */
function serveFileBody(
  request: IncomingMessage,
  response: ServerResponse,
  body: Buffer | string,
  headers: Record<string, string>,
): void {
  const buffer = typeof body === "string" ? Buffer.from(body) : body;
  const range = parseFakeRange(request.headers.range, buffer.length);
  if (range === "invalid") {
    response.writeHead(416, {
      ...headers,
      "accept-ranges": "bytes",
      "content-range": `bytes */${buffer.length}`,
    });
    response.end();
    return;
  }
  if (!range) {
    response.writeHead(200, {
      ...headers,
      "accept-ranges": "bytes",
      "content-length": String(buffer.length),
    });
    response.end(buffer);
    return;
  }
  const slice = buffer.subarray(range.start, range.end + 1);
  response.writeHead(206, {
    ...headers,
    "accept-ranges": "bytes",
    "content-range": `bytes ${range.start}-${range.end}/${buffer.length}`,
    "content-length": String(slice.length),
  });
  response.end(slice);
}

function parseFakeRange(
  value: string | string[] | undefined,
  total: number,
): { start: number; end: number } | "invalid" | undefined {
  if (typeof value !== "string") return undefined;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match) return undefined;
  const [, rawStart = "", rawEnd = ""] = match;
  if (rawStart === "" && rawEnd === "") return "invalid";
  if (rawStart === "") {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return "invalid";
    return { start: Math.max(0, total - suffix), end: total - 1 };
  }
  const start = Number(rawStart);
  const end = rawEnd === "" ? total - 1 : Number(rawEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
    return "invalid";
  }
  if (start >= total) return "invalid";
  return { start, end: Math.min(end, total - 1) };
}

function page<T>(items: T[], url: URL): { data: T[]; cursor: { previous: string | null; next: string | null } } {
  const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit") ?? 50)));
  // The cursor encodes the offset and the order so a follow-up request that
  // omits `order` still pages the same list, like a native provider cursor.
  const raw = url.searchParams.get("cursor");
  const requested = url.searchParams.get("order");
  let order: "asc" | "desc" = requested === "asc" ? "asc" : "desc";
  let offset = 0;
  if (raw) {
    const match = /^(asc|desc):(\d+)$/.exec(raw);
    if (match) {
      order = match[1] as "asc" | "desc";
      offset = Number(match[2]);
    } else {
      offset = Math.max(0, Number(raw) || 0);
    }
  }
  const sorted = [...items];
  if (order === "desc") sorted.reverse();
  const data = sorted.slice(offset, offset + limit);
  const encode = (value: number) => `${order}:${value}`;
  const next = offset + limit < sorted.length ? encode(offset + limit) : null;
  return { data, cursor: { previous: offset > 0 ? encode(Math.max(0, offset - limit)) : null, next } };
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const path = url.pathname;

  if (path === "/api/permission/request" && request.method === "GET") {
    sendJson(response, 200, {
      location: { directory: "/home/me/oktoso" },
      data: fakePermission ? [fakePermission] : [],
    });
    return;
  }
  if (path === "/api/form" && request.method === "GET") {
    sendJson(response, 200, {
      location: { directory: "/home/me/oktoso" },
      data: fakeForm ? [fakeForm] : [],
    });
    return;
  }
  const permissionReply = path.match(/^\/api\/session\/([^/]+)\/permission\/([^/]+)\/reply$/);
  if (permissionReply && request.method === "POST") {
    fakePermission = undefined;
    response.writeHead(204);
    response.end();
    return;
  }
  const formReply = path.match(/^\/api\/session\/([^/]+)\/form\/([^/]+)\/reply$/);
  if (formReply && request.method === "POST") {
    fakeForm = undefined;
    response.writeHead(204);
    response.end();
    return;
  }
  const formDelete = path.match(/^\/api\/session\/([^/]+)\/form\/([^/]+)$/);
  if (formDelete && request.method === "DELETE") {
    fakeForm = undefined;
    response.writeHead(204);
    response.end();
    return;
  }
  if (path === "/api/shell" && request.method === "GET") {
    const directory = url.searchParams.get("location[directory]") ?? undefined;
    const data = OPENCODE_SHELLS.filter(
      (shell) =>
        shell.status === "running" &&
        (!directory || shell.cwd === directory),
    );
    sendJson(response, 200, {
      location: { directory: directory ?? "/home/me/oktoso-api" },
      data,
    });
    return;
  }
  const shellOutputMatch = path.match(/^\/api\/shell\/([^/]+)\/output$/);
  if (shellOutputMatch && request.method === "GET") {
    const shell = OPENCODE_SHELLS.find((item) => item.id === shellOutputMatch[1]);
    if (!shell) {
      sendJson(response, 404, { _tag: "ShellNotFoundError", id: shellOutputMatch[1], message: "Shell not found" });
      return;
    }
    const text = OPENCODE_SHELL_OUTPUT[shell.id] ?? "";
    const cursor = Number(url.searchParams.get("cursor") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? 65_536);
    const start = Number.isFinite(cursor) ? Math.max(0, Math.min(cursor, text.length)) : 0;
    const chunk = text.slice(start, start + (Number.isFinite(limit) ? limit : 65_536));
    sendJson(response, 200, {
      location: { directory: shell.cwd },
      data: {
        output: chunk,
        cursor: start + chunk.length,
        size: text.length,
        truncated: false,
      },
    });
    return;
  }
  const shellMatch = path.match(/^\/api\/shell\/([^/]+)$/);
  if (shellMatch && request.method === "GET") {
    const shell = OPENCODE_SHELLS.find((item) => item.id === shellMatch[1]);
    if (!shell) {
      sendJson(response, 404, { _tag: "ShellNotFoundError", id: shellMatch[1], message: "Shell not found" });
      return;
    }
    sendJson(response, 200, {
      location: { directory: shell.cwd },
      data: shell,
    });
    return;
  }
  if (shellMatch && request.method === "DELETE") {
    const index = OPENCODE_SHELLS.findIndex((item) => item.id === shellMatch[1]);
    if (index >= 0) OPENCODE_SHELLS.splice(index, 1);
    response.writeHead(204);
    response.end();
    return;
  }
  if (path === "/api/event" && request.method === "GET") {
    response.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    response.write(`data: ${JSON.stringify({ id: "evt_connected", type: "server.connected", data: {} })}\n\n`);
    fakeEventClients.add(response);
    const timer = setInterval(() => response.write(": heartbeat\n\n"), 15_000);
    request.on("close", () => {
      clearInterval(timer);
      fakeEventClients.delete(response);
    });
    return;
  }
  if (path === "/api/agent" && request.method === "GET") {
    sendJson(response, 200, {
      data: [
        { id: "build", name: "Build", mode: "primary", hidden: false },
        { id: "plan", name: "Plan", mode: "primary", hidden: false },
        { id: "explore", name: "Explore", mode: "subagent", hidden: false },
      ],
      location: { directory: "/home/me/oktoso" },
    });
    return;
  }
  if (path === "/api/model" && request.method === "GET") {
    sendJson(response, 200, {
      data: [
        {
          id: "claude-sonnet",
          modelID: "claude-sonnet",
          providerID: "commandcode",
          name: "Claude Sonnet",
          type: "chat",
          enabled: true,
          variants: [{ id: "max" }, { id: "high" }],
        },
      ],
      location: { directory: "/home/me/oktoso" },
    });
    return;
  }
  const switchAgentMatch = path.match(/^\/api\/session\/([^/]+)\/agent$/);
  if (switchAgentMatch && request.method === "POST") {
    const session = OPENCODE_SESSIONS.find((item) => item.id === switchAgentMatch[1]);
    if (!session) {
      sendJson(response, 404, { _tag: "SessionNotFoundError", message: "Session not found" });
      return;
    }
    const body = await readBody(request);
    if (typeof body.agent !== "string" || !body.agent) {
      sendJson(response, 400, { _tag: "InvalidRequestError", message: "agent is required" });
      return;
    }
    session.agent = body.agent;
    broadcastEvent("session.updated", { sessionID: session.id });
    response.writeHead(204);
    response.end();
    return;
  }
  const switchModelMatch = path.match(/^\/api\/session\/([^/]+)\/model$/);
  if (switchModelMatch && request.method === "POST") {
    const session = OPENCODE_SESSIONS.find((item) => item.id === switchModelMatch[1]);
    if (!session) {
      sendJson(response, 404, { _tag: "SessionNotFoundError", message: "Session not found" });
      return;
    }
    const body = await readBody(request);
    const model = body.model && typeof body.model === "object"
      ? (body.model as { id?: unknown; providerID?: unknown; variant?: unknown })
      : undefined;
    if (typeof model?.id !== "string" || typeof model.providerID !== "string") {
      sendJson(response, 400, { _tag: "InvalidRequestError", message: "model is required" });
      return;
    }
    session.model = {
      id: model.id,
      providerID: model.providerID,
      ...(typeof model.variant === "string" ? { variant: model.variant } : {}),
    };
    broadcastEvent("session.updated", { sessionID: session.id });
    response.writeHead(204);
    response.end();
    return;
  }
  const moveMatch = path.match(/^\/api\/session\/([^/]+)\/move$/);
  if (moveMatch && request.method === "POST") {
    const session = [...OPENCODE_SESSIONS, ...OPENCODE_ARCHIVED_SESSIONS].find(
      (item) => item.id === moveMatch[1],
    );
    if (!session) {
      sendJson(response, 404, { _tag: "SessionNotFoundError", message: "Session not found" });
      return;
    }
    const body = await readBody(request);
    if (typeof body.directory !== "string" || !body.directory.startsWith("/")) {
      sendJson(response, 400, {
        _tag: "InvalidRequestError",
        message: "directory must be absolute",
      });
      return;
    }
    session.location.directory = body.directory;
    broadcastEvent("session.updated", { sessionID: session.id });
    response.writeHead(204);
    response.end();
    return;
  }
  if (path === "/api/session" && request.method === "POST") {
    const body = await readBody(request);
    const now = Date.now();
    const location = body.location && typeof body.location === "object"
      ? (body.location as { directory?: string })
      : {};
    const session = {
      id: `ses_fake_${now.toString(36)}`,
      projectID: "project-oktoso",
      agent: typeof body.agent === "string" ? body.agent : "build",
      model:
        body.model && typeof body.model === "object"
          ? (body.model as { id: string; providerID: string; variant?: string })
          : { id: "claude-sonnet", providerID: "commandcode" },
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: now, updated: now },
      title: typeof body.title === "string" && body.title ? body.title : "Untitled session",
      location: { directory: location.directory ?? "/home/me/oktoso" },
    };
    OPENCODE_SESSIONS.unshift(session);
    OPENCODE_MESSAGES[session.id] = [];
    broadcastEvent("session.created", { sessionID: session.id });
    sendJson(response, 200, { data: session });
    return;
  }
  if (path === "/api/fs/find") {
    const directory = (url.searchParams.get("location[directory]") ?? "")
      .replace(/\/+$/, "");
    const query = (url.searchParams.get("query") ?? "").trim().toLowerCase();
    if (!directory || !query) {
      response.writeHead(400, { "content-type": "application/json" });
      response.end(JSON.stringify({ _tag: "InvalidRequestError" }));
      return;
    }
    const limit = Math.max(
      1,
      Math.min(Number(url.searchParams.get("limit") ?? "50") || 50, 100),
    );
    const data = Object.keys(FAKE_FILES)
      .filter((key) => key.startsWith(`${directory}/`))
      .map((key) => key.slice(directory.length + 1))
      .filter((relative) => relative.toLowerCase().includes(query))
      .sort()
      .slice(0, limit)
      .map((relative) => ({ path: relative, type: "file" }));
    sendJson(response, 200, {
      location: { directory },
      data,
    });
    return;
  }
  if (path.startsWith("/api/fs/read/")) {
    const requested = decodeURIComponent(path.slice("/api/fs/read/".length));
    const directory = url.searchParams.get("location[directory]") ?? "";
    const segments = requested.split("/").filter((segment) => segment && segment !== ".");
    if (!directory || segments.length === 0 || segments.includes("..")) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("Not found");
      return;
    }
    const file = FAKE_FILES[`${directory}/${segments.join("/")}`];
    if (!file) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("Not found");
      return;
    }
    serveFileBody(request, response, file.body, {
      "content-type": file.type,
      "content-disposition": `attachment; filename="${segments.at(-1)}"`,
    });
    return;
  }
  if (path.startsWith("/api/files/")) {
    const name = path.split("/").at(-1) || "attachment";
    if (name.endsWith(".txt")) {
      serveFileBody(request, response, "fake attachment", {
        "content-type": "text/plain",
        "content-disposition": `inline; filename="${name}"`,
      });
      return;
    }
    serveFileBody(request, response, FAKE_PNG, {
      "content-type": "image/png",
      "content-disposition": `inline; filename="${name}"`,
    });
    return;
  }
  if (path === "/api/info") {
    sendJson(response, 200, { version: "0.0.0-fake-opencode" });
    return;
  }
  if (path === "/api/location") {
    const directory = url.searchParams.get("location[directory]") ?? "";
    const known = new Set([
      "/home/me/oktoso",
      "/home/me/oktoso-api",
      "/home/me/archive",
      ...OPENCODE_SESSIONS.map((session) => session.location.directory),
      ...OPENCODE_ARCHIVED_SESSIONS.map((session) => session.location.directory),
    ]);
    if (directory !== FAKE_MISSING_DIRECTORY && known.has(directory)) {
      sendJson(response, 200, { directory });
    } else {
      sendJson(response, 404, {
        _tag: "LocationNotFoundError",
        location: { directory },
        message: `Location not found: ${directory}`,
      });
    }
    return;
  }
  if (path === "/api/project") {
    sendJson(response, 200, [
      { id: "project-oktoso", canonical: "/home/me/oktoso" },
      { id: "project-oktoso-api", canonical: "/home/me/oktoso-api" },
      { id: "project-archive", canonical: "/home/me/archive" },
    ]);
    return;
  }
  if (path === "/api/worktree") {
    sendJson(response, 200, []);
    return;
  }
  if (path === "/api/session") {
    const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
    const source = search
      ? [...OPENCODE_SESSIONS, ...OPENCODE_ARCHIVED_SESSIONS]
      : OPENCODE_SESSIONS;
    const rows = search
      ? source.filter((session) =>
          [
            session.title,
            session.projectID,
            session.agent,
            session.location.directory,
          ]
            .join(" ")
            .toLowerCase()
            .includes(search),
        )
      : source;
    sendJson(response, 200, page(rows, url));
    return;
  }
  const forkMatch = path.match(/^\/api\/session\/([^/]+)\/fork$/);
  if (forkMatch && request.method === "POST") {
    const source = OPENCODE_SESSIONS.find(
      (item) => item.id === forkMatch[1],
    );
    if (!source) {
      sendJson(response, 404, {
        _tag: "SessionNotFoundError",
        message: "Session not found",
      });
      return;
    }
    const body = await readBody(request);
    const before = typeof body.before === "string" ? body.before : undefined;
    const sourceMessages = OPENCODE_MESSAGES[source.id] ?? [];
    const beforeIndex = before
      ? sourceMessages.findIndex((message) => message.id === before)
      : -1;
    if (before && beforeIndex === -1) {
      sendJson(response, 404, {
        _tag: "MessageNotFoundError",
        message: "Message not found",
      });
      return;
    }
    const now = Date.now();
    const id = `ses_fake_fork_${now.toString(36)}_${fakeForkSequence++}`;
    const lastMessageID = sourceMessages.at(-1)?.id;
    const boundaryMessageID =
      before ?? (typeof lastMessageID === "string" ? lastMessageID : "");
    const child: FakeOpenCodeSession = {
      ...source,
      id,
      parentID: undefined,
      fork: {
        sessionID: source.id,
        boundary: {
          type: before ? "before" : "through",
          messageID: boundaryMessageID,
        },
      },
      title: `${source.title} (fork)`,
      time: { created: now, updated: now },
    };
    OPENCODE_SESSIONS.unshift(child);
    OPENCODE_MESSAGES[id] = sourceMessages
      .slice(0, before ? beforeIndex : sourceMessages.length)
      .map((message) => ({ ...message }));
    broadcastEvent("session.created", { sessionID: id });
    sendJson(response, 200, { data: child });
    return;
  }
  const sessionMatch = path.match(/^\/api\/session\/([^/]+)$/);
  if (sessionMatch && request.method === "DELETE") {
    const sessionID = sessionMatch[1] ?? "";
    const index = OPENCODE_SESSIONS.findIndex((item) => item.id === sessionID);
    if (index === -1) {
      sendJson(response, 404, { _tag: "SessionNotFoundError", message: "Session not found" });
      return;
    }
    OPENCODE_SESSIONS.splice(index, 1);
    delete OPENCODE_MESSAGES[sessionID];
    broadcastEvent("session.deleted", { sessionID });
    response.writeHead(204);
    response.end();
    return;
  }
  if (sessionMatch && request.method === "PATCH") {
    const session = OPENCODE_SESSIONS.find((item) => item.id === sessionMatch[1]);
    if (!session) {
      sendJson(response, 404, {
        _tag: "SessionNotFoundError",
        message: "Session not found",
      });
      return;
    }
    const body = await readBody(request);
    if (typeof body.title !== "string" || !body.title.trim()) {
      sendJson(response, 400, {
        _tag: "InvalidRequestError",
        message: "title is required",
      });
      return;
    }
    session.title = body.title.trim();
    session.time.updated = Date.now();
    broadcastEvent("session.updated", { sessionID: session.id });
    response.writeHead(204);
    response.end();
    return;
  }
  if (sessionMatch && request.method === "GET") {
    // A child session that is not in the list, so the subagent tile can show a
    // live child without changing the session-list fixtures.
    const session =
      sessionMatch[1] === "ses_child_demo"
        ? {
            id: "ses_child_demo",
            projectID: "project-oktoso",
            agent: "general",
            model: { id: "claude-sonnet", providerID: "commandcode" },
            cost: 0,
            tokens: {
              input: 0,
              output: 0,
              reasoning: 0,
              cache: { read: 0, write: 0 },
            },
            time: {
              created: Date.now() - 60_000,
              updated: Date.now() - 1_000,
              busy: Date.now() - 1_000,
            },
            title: "Check the refresh fix",
            location: { directory: "/home/me/oktoso" },
          }
        : [...OPENCODE_SESSIONS, ...OPENCODE_ARCHIVED_SESSIONS].find(
            (item) => item.id === sessionMatch[1],
          );
    if (!session) {
      sendJson(response, 404, { _tag: "SessionNotFoundError", message: "Session not found" });
      return;
    }
    const revert = OPENCODE_REVERTS[session.id];
    sendJson(response, 200, {
      data: { ...session, ...(revert ? { revert } : {}) },
    });
    return;
  }
  const messagesMatch = path.match(/^\/api\/session\/([^/]+)\/message$/);
  if (messagesMatch) {
    const messages = OPENCODE_MESSAGES[messagesMatch[1] ?? ""];
    if (!messages) {
      sendJson(response, 404, { _tag: "SessionNotFoundError", message: "Session not found" });
      return;
    }
    sendJson(response, 200, page(messages, url));
    return;
  }
  const inboxMatch = path.match(/^\/api\/session\/([^/]+)\/inbox$/);
  if (inboxMatch && request.method === "GET") {
    const sessionID = inboxMatch[1] ?? "";
    if (!OPENCODE_MESSAGES[sessionID]) {
      sendJson(response, 404, { _tag: "SessionNotFoundError", message: "Session not found" });
      return;
    }
    sendJson(response, 200, { data: OPENCODE_INBOX[sessionID] ?? [] });
    return;
  }
  const inboxItemMatch = path.match(/^\/api\/session\/([^/]+)\/inbox\/([^/]+)$/);
  if (inboxItemMatch) {
    const sessionID = inboxItemMatch[1] ?? "";
    const itemID = inboxItemMatch[2] ?? "";
    const items = OPENCODE_INBOX[sessionID] ?? [];
    const index = items.findIndex((item) => item.id === itemID);
    if (index < 0) {
      sendJson(response, 404, { _tag: "NotFoundError", message: "Inbox item not found" });
      return;
    }
    if (request.method === "PATCH") {
      const body = await readBody(request);
      items[index] = {
        ...items[index]!,
        delivery: body.delivery === "queue" ? "queue" : "steer",
      };
      response.writeHead(204);
      response.end();
      return;
    }
    if (request.method === "DELETE") {
      items.splice(index, 1);
      response.writeHead(204);
      response.end();
      return;
    }
  }
  const diffMatch = path.match(/^\/api\/session\/([^/]+)\/diff$/);
  if (diffMatch && request.method === "GET") {
    const sessionID = diffMatch[1] ?? "";
    if (!OPENCODE_MESSAGES[sessionID]) {
      sendJson(response, 404, {
        _tag: "SessionNotFoundError",
        message: "Session not found",
      });
      return;
    }
    sendJson(response, 200, {
      data:
        sessionID === "ses_rust"
          ? []
          : [
              {
                file: "src/auth.ts",
                status: "modified",
                additions: 2,
                deletions: 1,
              },
            ],
    });
    return;
  }
  const revertStageMatch = path.match(/^\/api\/session\/([^/]+)\/revert\/stage$/);
  if (revertStageMatch && request.method === "POST") {
    const sessionID = revertStageMatch[1] ?? "";
    if (!OPENCODE_MESSAGES[sessionID]) {
      sendJson(response, 404, {
        _tag: "SessionNotFoundError",
        message: "Session not found",
      });
      return;
    }
    const body = await readBody(request);
    const messageID =
      typeof body.messageID === "string" ? body.messageID : "";
    if (!messageID) {
      sendJson(response, 400, {
        _tag: "InvalidRequestError",
        message: "messageID is required",
      });
      return;
    }
    const revert = {
      messageID,
      files:
        body.files === true
          ? [
              {
                file: "src/auth.ts",
                status: "modified",
                additions: 2,
                deletions: 1,
              },
            ]
          : [],
    };
    OPENCODE_REVERTS[sessionID] = revert;
    broadcastEvent("session.revert.staged", { sessionID, ...revert });
    sendJson(response, 200, { data: revert });
    return;
  }
  const revertCommitMatch = path.match(/^\/api\/session\/([^/]+)\/revert\/commit$/);
  if (revertCommitMatch && request.method === "POST") {
    const sessionID = revertCommitMatch[1] ?? "";
    const revert = OPENCODE_REVERTS[sessionID];
    if (revert) {
      // Committing hides the reverted turn, matching the provider contract
      // retry uses before resending the same prompt.
      const messages = OPENCODE_MESSAGES[sessionID];
      const boundary = messages?.findIndex(
        (message) => message.id === revert.messageID,
      );
      if (messages && boundary !== undefined && boundary >= 0) {
        messages.splice(boundary);
      }
    }
    delete OPENCODE_REVERTS[sessionID];
    broadcastEvent("session.revert.committed", {
      sessionID,
    });
    response.writeHead(204);
    response.end();
    return;
  }
  const revertMatch = path.match(/^\/api\/session\/([^/]+)\/revert$/);
  if (revertMatch && request.method === "DELETE") {
    delete OPENCODE_REVERTS[revertMatch[1] ?? ""];
    broadcastEvent("session.revert.cleared", {
      sessionID: revertMatch[1],
    });
    response.writeHead(204);
    response.end();
    return;
  }
  const syntheticMatch = path.match(/^\/api\/session\/([^/]+)\/synthetic$/);
  if (syntheticMatch && request.method === "POST") {
    const sessionID = syntheticMatch[1] ?? "";
    if (!OPENCODE_MESSAGES[sessionID]) {
      sendJson(response, 404, {
        _tag: "SessionNotFoundError",
        message: "Session not found",
      });
      return;
    }
    const body = await readBody(request);
    const text = typeof body.text === "string" ? body.text : "";
    const id =
      typeof body.id === "string" && body.id
        ? body.id
        : `msg_synthetic_${Date.now().toString(36)}`;
    const items = (OPENCODE_INBOX[sessionID] ??= []);
    const existing = items.find((item) => item.id === id);
    const item: FakeOpenCodeInboxItem = existing ?? {
      id,
      type: "synthetic",
      delivery: "steer",
      time: { created: Date.now() },
      payload: {
        text,
        ...(typeof body.description === "string"
          ? { description: body.description }
          : {}),
        ...(body.metadata && typeof body.metadata === "object"
          ? { metadata: body.metadata as Record<string, unknown> }
          : {}),
      },
    };
    if (!existing) items.push(item);
    sendJson(response, 200, { data: { ...item, sessionID } });
    return;
  }
  const promptMatch = path.match(/^\/api\/session\/([^/]+)\/prompt$/);
  if (promptMatch && request.method === "POST") {
    const sessionID = promptMatch[1] ?? "";
    const body = await readBody(request);
    const messages = OPENCODE_MESSAGES[sessionID];
    if (!messages) {
      sendJson(response, 404, { _tag: "SessionNotFoundError", message: "Session not found" });
      return;
    }
    // Sending accepts a staged revert: the reverted turn leaves the visible
    // conversation before the new prompt is appended.
    const revert = OPENCODE_REVERTS[sessionID];
    if (revert) {
      const boundary = messages.findIndex(
        (message) => message.id === revert.messageID,
      );
      if (boundary >= 0) messages.splice(boundary);
    }
    delete OPENCODE_REVERTS[sessionID];
    const text = typeof body.text === "string" ? body.text : "";
    if (body.delivery === "queue") {
      const item: FakeOpenCodeInboxItem = {
        id: `msg_inb_fake_${Date.now().toString(36)}`,
        type: "user",
        delivery: "queue",
        time: { created: Date.now() },
        payload: { text },
      };
      (OPENCODE_INBOX[sessionID] ??= []).push(item);
      sendJson(response, 200, { data: { id: item.id, delivery: "queue" } });
      return;
    }
    const session = OPENCODE_SESSIONS.find((item) => item.id === sessionID);
    const busy =
      session !== undefined &&
      session.time.busy !== undefined &&
      (session.time.idle === undefined || session.time.busy > session.time.idle);
    if (body.delivery === "steer" && busy) {
      const item: FakeOpenCodeInboxItem = {
        id: `msg_inb_steer_fake_${Date.now().toString(36)}`,
        type: "user",
        delivery: "steer",
        time: { created: Date.now() },
        payload: { text },
      };
      (OPENCODE_INBOX[sessionID] ??= []).push(item);
      broadcastEvent("session.inbox.enqueued", {
        sessionID,
        inboxID: item.id,
        item,
      });
      sendJson(response, 200, { data: { id: item.id, delivery: "steer" } });
      return;
    }
    const files = Array.isArray(body.files)
      ? body.files.map((entry) => {
          const file =
            entry && typeof entry === "object"
              ? (entry as Record<string, unknown>)
              : {};
          const uri = typeof file.uri === "string" ? file.uri : "";
          const match = /^data:([^;]+);base64,(.*)$/.exec(uri);
          return {
            data: match?.[2] ?? "",
            mime: match?.[1] ?? "application/octet-stream",
            source: { type: "inline" },
            name: typeof file.name === "string" ? file.name : "Attachment",
          };
        })
      : [];
    const now = Date.now();
    const userID = `msg_fake_${now.toString(36)}`;
    messages.push({
      id: userID,
      type: "user",
      time: { created: now },
      text,
      files,
      agents: [],
    });
    const replyID = `msg_fake_reply_${now.toString(36)}`;
    const replyText = `Fake reply: ${text}`;
    messages.push({
      id: replyID,
      type: "assistant",
      time: { created: now + 1, completed: now + 2 },
      agent: "build",
      model: { id: "claude-sonnet", providerID: "commandcode" },
      content: [{ type: "text", text: replyText }],
    });
    const slow = text.startsWith("Slow ");
    if (session) {
      session.time.busy = now;
      session.time.updated = now;
      if (slow) {
        session.time.idle = undefined;
        session.outcome = undefined;
        broadcastEvent("session.updated", { sessionID });
      }
    }
    const replyPartID = `part_${replyID}_text`;
    broadcastEvent("message.updated", {
      sessionID,
      info: {
        id: userID,
        sessionID,
        type: "user",
        time: { created: now },
        text,
        files,
      },
    });
    broadcastEvent("message.updated", {
      sessionID,
      info: {
        id: replyID,
        sessionID,
        type: "assistant",
        time: { created: now + 1 },
        content: [],
      },
    });
    setTimeout(() => {
      broadcastEvent("message.part.updated", {
        sessionID,
        part: {
          id: replyPartID,
          messageID: replyID,
          sessionID,
          type: "text",
          text: replyText.slice(0, Math.ceil(replyText.length / 2)),
        },
      });
    }, 25);
    setTimeout(() => {
      broadcastEvent("message.part.updated", {
        sessionID,
        part: {
          id: replyPartID,
          messageID: replyID,
          sessionID,
          type: "text",
          text: replyText,
        },
      });
    }, 50);
    setTimeout(() => {
      broadcastEvent("message.updated", {
        sessionID,
        info: {
          id: replyID,
          sessionID,
          type: "assistant",
          time: { created: now + 1, completed: now + 2 },
        },
      });
    }, 75);
    setTimeout(() => {
      if (session) {
        session.time.updated = now + 2;
        session.time.idle = now + 2;
        session.time.busy = undefined;
        session.outcome = "succeeded";
      }
      broadcastEvent("session.updated", { sessionID });
    }, slow ? 10_000 : 100);
    sendJson(response, 200, { data: { id: userID } });
    return;
  }
  const compactMatch = path.match(/^\/api\/session\/([^/]+)\/compact$/);
  if (compactMatch && request.method === "POST") {
    response.writeHead(204);
    response.end();
    return;
  }
  const interruptMatch = path.match(/^\/api\/session\/([^/]+)\/interrupt$/);
  if (interruptMatch && request.method === "POST") {
    sendJson(response, 200, { interrupted: true });
    return;
  }
  const viewMatch = path.match(/^\/api\/session\/([^/]+)\/view$/);
  if (viewMatch && request.method === "POST") {
    response.writeHead(204);
    response.end();
    return;
  }
  if (path === "/api/v1/folders/" && request.method === "GET") {
    sendJson(response, 200, OWUI_FOLDERS);
    return;
  }
  if (path === "/api/v1/files/" && request.method === "POST") {
    for await (const _chunk of request) {
      // Drain the multipart body; the fake only needs to issue an id.
    }
    sendJson(response, 200, {
      id: `file_fake_${Date.now().toString(36)}`,
      filename: "upload",
    });
    return;
  }
  if (
    path.match(/^\/api\/v1\/files\/[^/]+\/process\/status$/) &&
    request.method === "GET"
  ) {
    sendJson(response, 200, { status: "completed" });
    return;
  }
  if (path === "/api/v1/models") {
    sendJson(response, 200, {
      data: [
        { id: "fake-model", name: "Fake Model" },
        { id: "fake-model-2", name: "Fake Model 2" },
      ],
    });
    return;
  }
  if (path === "/api/config") {
    sendJson(response, 200, { name: "Open WebUI", version: "0.0.0-fake-openwebui" });
    return;
  }
  const folderChatsMatch = path.match(
    /^\/api\/v1\/chats\/folder\/([^/]+)\/list$/,
  );
  if (folderChatsMatch && request.method === "GET") {
    const folderID = folderChatsMatch[1] ?? "";
    const rows = sortedOwuiChats()
      .filter((chat) => chat.folder_id === folderID)
      .map(owuiSummary);
    sendJson(response, 200, rows);
    return;
  }
  if (path === "/api/v1/chats/list" && request.method === "GET") {
    const page = Number(url.searchParams.get("page") ?? "0");
    const rows = page > 1 ? [] : sortedOwuiChats().map(owuiSummary);
    sendJson(response, 200, rows);
    return;
  }
  if (path === "/api/v1/chats/search" && request.method === "GET") {
    const text = (url.searchParams.get("text") ?? "").toLowerCase();
    const page = Number(url.searchParams.get("page") ?? "1");
    const rows =
      page > 1
        ? []
        : sortedOwuiChats()
            .filter((chat) => chat.title.toLowerCase().includes(text))
            .map(owuiSummary);
    sendJson(response, 200, rows);
    return;
  }
  if (path === "/api/v1/chats/new" && request.method === "POST") {
    const body = await readBody(request);
    const chatInput = body.chat && typeof body.chat === "object"
      ? (body.chat as Record<string, unknown>)
      : {};
    const now = Math.floor(Date.now() / 1000);
    const id = `chat_fake_${Date.now().toString(36)}`;
    const title = typeof chatInput.title === "string" ? chatInput.title : "New Chat";
    const models = Array.isArray(chatInput.models)
      ? chatInput.models.filter((model): model is string => typeof model === "string")
      : ["fake-model"];
    const chat: FakeOwuiChat = {
      id,
      title,
      created_at: now,
      updated_at: now,
      last_read_at: now,
      active: false,
      chat: {
        title,
        models: models.length > 0 ? models : ["fake-model"],
        history: { currentId: null, messages: {} },
      },
    };
    OWUI_CHATS.set(id, chat);
    sendJson(response, 200, { ...chat, user_id: "fake-user" });
    return;
  }
  if (path === "/api/chat/completions" && request.method === "POST") {
    const body = await readBody(request);
    const chatID = typeof body.chat_id === "string" ? body.chat_id : "";
    const assistantID = typeof body.id === "string" ? body.id : "";
    const chat = OWUI_CHATS.get(chatID);
    if (!chat) {
      sendJson(response, 404, { detail: "Chat not found" });
      return;
    }
    const assistant = chat.chat.history.messages[assistantID];
    const userText = chat.chat.history.messages[
      typeof (body.user_message as { id?: unknown } | undefined)?.id === "string"
        ? ((body.user_message as { id: string }).id)
        : ""
    ]?.content;
    const reply = `Fake Open WebUI reply: ${userText ?? ""}`;
    if (assistant) {
      assistant.content = reply;
      assistant.done = true;
      assistant.timestamp = Math.floor(Date.now() / 1000);
    }
    chat.updated_at = Math.floor(Date.now() / 1000);
    if (body.stream === true && assistant) {
      response.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      const parts = [reply.slice(0, 10), reply.slice(10, 24), reply.slice(24)].filter(Boolean);
      const delayed = String(userText ?? "").includes("Stream delay");
      const writePart = (index: number) => {
        if (index >= parts.length) {
          response.write("data: [DONE]\n\n");
          response.end();
          return;
        }
        response.write(
          `data: ${JSON.stringify({
            id: assistantID,
            choices: [{ index: 0, delta: { content: parts[index] } }],
          })}\n\n`,
        );
        if (delayed) setTimeout(() => writePart(index + 1), 250);
        else writePart(index + 1);
      };
      writePart(0);
      return;
    }
    sendJson(response, 200, {
      status: true,
      task_ids: [`task_${chatID}`],
      chat_id: chatID,
    });
    return;
  }
  const owuiChatMatch = path.match(/^\/api\/v1\/chats\/([^/]+)$/);
  if (owuiChatMatch && request.method === "GET") {
    const chat = OWUI_CHATS.get(owuiChatMatch[1] ?? "");
    if (!chat) {
      sendJson(response, 401, { detail: "Not found" });
      return;
    }
    sendJson(response, 200, { ...chat, user_id: "fake-user" });
    return;
  }
  if (owuiChatMatch && request.method === "DELETE") {
    OWUI_CHATS.delete(owuiChatMatch[1] ?? "");
    response.writeHead(200);
    response.end();
    return;
  }
  if (owuiChatMatch && request.method === "POST") {
    const chat = OWUI_CHATS.get(owuiChatMatch[1] ?? "");
    if (!chat) {
      sendJson(response, 401, { detail: "Not found" });
      return;
    }
    const body = await readBody(request);
    const incoming = body.chat && typeof body.chat === "object"
      ? (body.chat as Record<string, unknown>)
      : {};
    const incomingHistory = incoming.history && typeof incoming.history === "object"
      ? (incoming.history as Record<string, unknown>)
      : {};
    const incomingMessages = incomingHistory.messages && typeof incomingHistory.messages === "object"
      ? (incomingHistory.messages as Record<string, FakeOwuiMessage>)
      : {};
    if (typeof incoming.title === "string" && incoming.title.trim()) {
      chat.title = incoming.title.trim();
      chat.chat.title = incoming.title.trim();
    }
    Object.assign(chat.chat.history.messages, incomingMessages);
    if (typeof incomingHistory.currentId === "string" || incomingHistory.currentId === null) {
      chat.chat.history.currentId = incomingHistory.currentId as string | null;
    }
    if (Array.isArray(incoming.models)) {
      chat.chat.models = incoming.models.filter((model): model is string => typeof model === "string");
    }
    chat.updated_at = Math.floor(Date.now() / 1000);
    sendJson(response, 200, { ...chat, user_id: "fake-user" });
    return;
  }
  if (path.match(/^\/api\/tasks\/chat\/[^/]+\/stop$/) && request.method === "POST") {
    sendJson(response, 200, { message: "Stopped" });
    return;
  }
  if (path === "/v1/capabilities") {
    sendJson(response, 200, {
      object: "hermes.api_server.capabilities",
      version: "0.0.0-fake-hermes",
      auth: { type: "bearer", required: true },
      features: { model_options: true, session_model_lock: true },
      capabilities: ["sessions", "messages", "runs", "approvals", "steer", "stop"],
    });
    return;
  }
  if (path === "/api/model/options" && request.method === "GET") {
    sendJson(response, 200, {
      model: "hermes-local",
      provider: "hermes",
      providers: [
        {
          slug: "hermes",
          name: "Hermes",
          is_current: true,
          authenticated: true,
          models: ["hermes-local", "hermes-fast"],
        },
        {
          slug: "locked-provider",
          name: "Locked provider",
          is_current: false,
          authenticated: false,
          models: [],
        },
      ],
    });
    return;
  }
  if (path === "/api/sessions" && request.method === "GET") {
    const limit = Math.max(1, Math.min(500, Number(url.searchParams.get("limit") ?? 50)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));
    const title = url.searchParams.get("title")?.toLowerCase();
    let rows = [...HERMES_SESSIONS.values()].sort(
      (left, right) => right.last_active - left.last_active,
    );
    if (title) {
      rows = rows.filter((session) =>
        `${session.title} ${session.preview}`.toLowerCase().includes(title),
      );
    }
    const data = rows.slice(offset, offset + limit);
    sendJson(response, 200, {
      object: "list",
      data,
      limit,
      offset,
      has_more: offset + data.length < rows.length,
    });
    return;
  }
  if (path === "/api/sessions" && request.method === "POST") {
    const body = await readBody(request);
    hermesSequence += 1;
    const now = Date.now() / 1000;
    const session: FakeHermesSession = {
      id: `api-${hermesSequence}`,
      title:
        typeof body.title === "string" && body.title.trim()
          ? body.title.trim()
          : "New Hermes session",
      source: "api_server",
      model: "hermes-local",
      started_at: now,
      ended_at: null,
      end_reason: null,
      last_active: now,
      preview: "",
      message_count: 0,
      parent_session_id: null,
      pinned: false,
      archived: false,
      hidden: false,
      input_tokens: 0,
      output_tokens: 0,
      estimated_cost_usd: 0,
      actual_cost_usd: null,
    };
    HERMES_SESSIONS.set(session.id, session);
    HERMES_MESSAGES[session.id] = [
      {
        id: hermesSequence,
        session_id: session.id,
        role: "session_meta",
        content: null,
        timestamp: now,
        finish_reason: null,
        tool_calls: null,
        tool_name: null,
        tool_call_id: null,
        display_kind: null,
      },
    ];
    sendJson(response, 201, { object: "hermes.session", session });
    return;
  }
  const hermesSessionMatch = path.match(/^\/api\/sessions\/([^/]+)$/);
  if (hermesSessionMatch && request.method === "DELETE") {
    const sessionID = hermesSessionMatch[1] ?? "";
    if (!HERMES_SESSIONS.delete(sessionID)) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    delete HERMES_MESSAGES[sessionID];
    sendJson(response, 200, { deleted: true });
    return;
  }
  if (hermesSessionMatch && request.method === "GET") {
    const session = HERMES_SESSIONS.get(hermesSessionMatch[1] ?? "");
    if (!session) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    sendJson(response, 200, { object: "hermes.session", session });
    return;
  }
  const hermesModelLockMatch = path.match(/^\/api\/sessions\/([^/]+)\/model$/);
  if (hermesModelLockMatch && request.method === "POST") {
    const session = HERMES_SESSIONS.get(hermesModelLockMatch[1] ?? "");
    if (!session) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    const body = await readBody(request);
    if (typeof body.provider !== "string" || typeof body.model !== "string") {
      sendJson(response, 400, { error: "provider and model are required" });
      return;
    }
    session.model = body.model;
    sendJson(response, 200, {
      object: "hermes.session.model_lock",
      session_id: session.id,
      runtime: {
        provider: body.provider,
        model: body.model,
        route_source: "raw_request",
        model_lock: "accepted",
      },
    });
    return;
  }
  const hermesMessagesMatch = path.match(/^\/api\/sessions\/([^/]+)\/messages$/);
  if (hermesMessagesMatch && request.method === "GET") {
    const sessionID = hermesMessagesMatch[1] ?? "";
    if (!HERMES_SESSIONS.has(sessionID)) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    const limit = Math.max(1, Math.min(500, Number(url.searchParams.get("limit") ?? 50)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));
    const order = url.searchParams.get("order") === "oldest" ? "oldest" : "latest";
    const rows = [...(HERMES_MESSAGES[sessionID] ?? [])].sort(
      (left, right) => left.id - right.id,
    );
    // `latest` selects the newest window but returns it chronologically, like
    // the real API. The adapter reverses it for a `desc` hub page.
    const data =
      order === "latest"
        ? rows.slice(
            Math.max(0, rows.length - offset - limit),
            Math.max(0, rows.length - offset),
          )
        : rows.slice(offset, offset + limit);
    sendJson(response, 200, {
      object: "list",
      session_id: sessionID,
      data,
      pagination: { limit, offset, order, returned: data.length },
    });
    return;
  }
  if (path === "/v1/runs" && request.method === "GET") {
    // Hermes has no run list; pending approvals come from the stream or a run
    // detail read.
    sendJson(response, 405, { error: "method_not_allowed" });
    return;
  }
  if (path === "/v1/runs" && request.method === "POST") {
    const body = await readBody(request);
    const sessionID = typeof body.session_id === "string" ? body.session_id : "";
    const text =
      typeof body.message === "string"
        ? body.message
        : typeof body.input === "string"
          ? body.input
          : "";
    const session = HERMES_SESSIONS.get(sessionID);
    if (!session) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    const run = createHermesRun(session, text);
    sendJson(response, 202, {
      object: "hermes.run",
      run_id: run.id,
      status: run.status,
      session_id: session.id,
    });
    return;
  }
  const hermesRunMatch = path.match(/^\/v1\/runs\/([^/]+)$/);
  if (hermesRunMatch && request.method === "GET") {
    const run = HERMES_RUNS.get(hermesRunMatch[1] ?? "");
    if (!run) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    sendJson(response, 200, {
      object: "hermes.run",
      run_id: run.id,
      status: run.status,
      created_at: run.created_at,
      updated_at: run.updated_at,
      session_id: run.session_id,
      model: "hermes-local",
      last_event: run.status,
      execution_generation: 1,
      ...(run.approval && run.status === "waiting_for_approval"
        ? { approval: run.approval }
        : {}),
      pending_controls: hermesPendingControls(run),
    });
    return;
  }
  const hermesRunEventsMatch = path.match(/^\/v1\/runs\/([^/]+)\/events$/);
  if (hermesRunEventsMatch && request.method === "GET") {
    const run = HERMES_RUNS.get(hermesRunEventsMatch[1] ?? "");
    if (!run) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    const headerSeq = Number(request.headers["last-event-id"] ?? 0);
    const querySeq = Number(url.searchParams.get("last_seq") ?? 0);
    const since = Math.max(
      Number.isFinite(headerSeq) ? headerSeq : 0,
      Number.isFinite(querySeq) ? querySeq : 0,
    );
    streamHermesRun(run, response, since);
    return;
  }
  const hermesChatStreamMatch = path.match(/^\/api\/sessions\/([^/]+)\/chat\/stream$/);
  if (hermesChatStreamMatch && request.method === "POST") {
    const sessionID = hermesChatStreamMatch[1] ?? "";
    const session = HERMES_SESSIONS.get(sessionID);
    if (!session) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    const body = await readBody(request);
    const text = typeof body.message === "string" ? body.message : "";
    const run = createHermesRun(session, text);
    streamHermesRun(run, response);
    return;
  }
  const hermesApprovalMatch = path.match(/^\/v1\/runs\/([^/]+)\/approval$/);
  if (hermesApprovalMatch && request.method === "POST") {
    const run = HERMES_RUNS.get(hermesApprovalMatch[1] ?? "");
    if (!run || !run.approval) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    const body = await readBody(request);
    const choice = typeof body.choice === "string" ? body.choice : "deny";
    run.approval = undefined;
    if (choice === "deny") {
      finishHermesRun(run, "Denied. Nothing was changed.", "cancelled");
    } else {
      finishHermesRun(run, "Approved. The run continues.", "completed");
    }
    sendJson(response, 200, {
      run_id: run.id,
      status: run.status,
      pending_controls: [],
    });
    return;
  }
  const hermesClarifyMatch = path.match(/^\/v1\/runs\/([^/]+)\/clarify$/);
  if (hermesClarifyMatch && request.method === "POST") {
    const run = HERMES_RUNS.get(hermesClarifyMatch[1] ?? "");
    if (!run || !run.clarifyPrompt) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    const body = await readBody(request);
    const answer = Array.isArray(body.answer)
      ? body.answer.join(", ")
      : String(body.answer ?? "");
    run.clarifyPrompt = undefined;
    finishHermesRun(run, `Using ${answer}.`, "completed");
    sendJson(response, 200, {
      run_id: run.id,
      status: run.status,
      pending_controls: [],
    });
    return;
  }
  const hermesSteerMatch = path.match(/^\/v1\/runs\/([^/]+)\/steer$/);
  if (hermesSteerMatch && request.method === "POST") {
    const run = HERMES_RUNS.get(hermesSteerMatch[1] ?? "");
    if (!run) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    sendJson(response, 200, { run_id: run.id, accepted: true });
    return;
  }
  const hermesStopMatch = path.match(/^\/v1\/runs\/([^/]+)\/stop$/);
  if (hermesStopMatch && request.method === "POST") {
    const run = HERMES_RUNS.get(hermesStopMatch[1] ?? "");
    if (!run) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    finishHermesRun(run, "", "cancelled");
    sendJson(response, 200, { run_id: run.id, status: "cancelled" });
    return;
  }
  if (path === "/health") {
    sendJson(response, 200, { ok: true });
    return;
  }

  sendJson(response, 404, { error: "not_found", path });
}

export async function createFakeProviderServer(
  options: FakeServerOptions,
): Promise<FakeProviderServer> {
  const host = options.host ?? "127.0.0.1";
  const server = createServer((request, response) => {
    void handle(request, response).catch((error) => {
      sendJson(response, 500, {
        error: error instanceof Error ? error.message : String(error),
      });
    });
  });
  // Track sockets ourselves: a socket in a stalled write can outlive
  // `closeAllConnections` in tests and keep `close` from firing.
  const sockets = new Set<Socket>();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  const forceClose = () => {
    server.closeAllConnections();
    for (const socket of sockets) socket.destroy();
  };

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  return {
    kind: options.kind,
    port: address.port,
    url: `http://${host}:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        // Stop accepting, then destroy open sockets. Keep sweeping because a
        // connection attempt already in flight can land after the first pass.
        let sweep: ReturnType<typeof setInterval> | undefined;
        server.close((error) => {
          if (sweep) clearInterval(sweep);
          error ? reject(error) : resolve();
        });
        forceClose();
        sweep = setInterval(forceClose, 25);
        sweep.unref?.();
      }),
    closeAllConnections: forceClose,
  };
}

export async function createFakeProviderServers(): Promise<FakeProviderServer[]> {
  return Promise.all([
    createFakeProviderServer({ kind: "opencode", port: 4101 }),
    createFakeProviderServer({ kind: "openwebui", port: 4102 }),
    createFakeProviderServer({ kind: "hermes", port: 4103 }),
  ]);
}
