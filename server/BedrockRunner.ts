import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { BedrockVersion, MinecraftEdition } from '../interfaces/types.js';
import { JSONFile } from './utils/JSONFile.js';
import { wait } from './utils/Wait.js';

export class BedrockRunner {
    static get bedrockExecutable(): string {
        // Mojang ships 'bedrock_server.exe' on Windows and 'bedrock_server' on Linux.
        return process.platform === 'win32' ? 'bedrock_server.exe' : 'bedrock_server';
    }

    protected bedrock: ChildProcessWithoutNullStreams | undefined;
    private _stdout: string[] = [];
    private _stderr: string[] = [];
    private exitCode: number | null = null;

    constructor(private basePath: string) {
        if (!fs.existsSync(basePath)) {
            fs.mkdirSync(basePath, { recursive: true });
        }
    }

    public get stdout(): string[] {
        return this._stdout;
    }

    public get stderr(): string[] {
        return this._stderr;
    }

    public get pid(): number {
        return this.bedrock?.pid ?? 0;
    }

    public get lastExitCode(): number | null {
        return this.exitCode;
    }

    public stop(): void {
        if (this.bedrock != null) {
            this.bedrock.stdin.write(`stop${os.EOL}`);
        }
    }

    public async backup(): Promise<void> {
        if (this.bedrock != null) {
            this.bedrock.stdin.write(`save hold${os.EOL}`);
            await wait(10 * 1000);
            this.bedrock.stdin.write(`save resume${os.EOL}`);
        }
    }

    public version(): BedrockVersion | null {
        const versionFile = path.join(this.basePath, 'version.json');
        if (JSONFile.exists(versionFile) === false) {
            return null;
        }

        try {
            const version = JSONFile.read<BedrockVersion>(versionFile);
            return { ...version, edition: version.edition ?? MinecraftEdition.Bedrock };
        } catch {
            return null;
        }
    }

    public async start(): Promise<void> {
        this._stdout = [];
        this._stderr = [];

        const executable = path.join(this.basePath, BedrockRunner.bedrockExecutable);

        // On Linux, ensure the server binary is executable. The unzip extraction
        // doesn't always preserve the unix execute bit cleanly.
        if (process.platform !== 'win32') {
            try {
                fs.chmodSync(executable, 0o755);
            } catch (e) {
                console.log(`Warning: could not chmod ${executable}: ${(e as Error).message}`);
            }
        }

        // The Linux Bedrock server requires LD_LIBRARY_PATH to find its bundled libs.
        const env = { ...process.env };
        if (process.platform !== 'win32') {
            const existingLd = env.LD_LIBRARY_PATH ?? '';
            env.LD_LIBRARY_PATH = existingLd.length > 0 ? `${this.basePath}:${existingLd}` : this.basePath;
        }

        const serverProcess = new Promise((resolve, reject) => {
            console.log(`Starting Bedrock Server at '${this.basePath}'`);
            this.bedrock = spawn(executable, [], { cwd: this.basePath, env });
            console.log(`Started Bedrock Server PID:${this.pid}`);

            // Linux uses '\n', Windows uses '\r\n'. Normalise by splitting on /\r?\n/.
            let partialLine = '';
            this.bedrock.stdout.on('data', (data: Buffer | string) => {
                const text = data.toString();
                const combined = partialLine + text;
                const parts = combined.split(/\r?\n/);
                // The last element may be a partial line if the chunk didn't end on a newline.
                partialLine = parts.pop() ?? '';
                parts.filter((line) => line.length > 0).forEach((line) => this._stdout.push(line));
            });

            this.bedrock.stderr.on('data', (data: Buffer | string) => {
                this._stderr.push(data.toString());
            });

            this.bedrock.on('exit', (code: number | null) => {
                // Flush any remaining partial line on exit.
                if (partialLine.length > 0) {
                    this._stdout.push(partialLine);
                    partialLine = '';
                }
                this.exitCode = code ?? null;
                console.log('child process exited with code ' + (code ?? 'null').toString());
                resolve(code);
            });

            this.bedrock.on('error', (err: Error) => {
                reject(err);
            });
        });

        await serverProcess;
        this.bedrock = undefined;
    }
}
