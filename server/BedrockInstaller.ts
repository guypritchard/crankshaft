import unzipper from 'unzipper';
import fs from 'fs';
import path from 'path';
import { JSONFile } from './utils/JSONFile.js';
import { BedrockVersion, MinecraftEdition } from '../interfaces/types.js';

export class BedrockInstaller {
    public async install(version: BedrockVersion, versionCache: string, basePath: string): Promise<void> {
        const p = new Promise((resolve, reject) => {
            fs.createReadStream(path.join(versionCache, version.filename))
                .pipe(unzipper.Parse())
                .on('entry', function (entry) {
                    const fileName = entry.path;
                    const type = entry.type; // 'Directory' or 'File'
                    if (type === 'File') {
                        entry.pipe(fs.createWriteStream(path.join(basePath, fileName), { flags: 'w' }));
                    } else {
                        if (!fs.existsSync(path.join(basePath, entry.path))) {
                            console.log(path.join(basePath, entry.path));
                            fs.mkdirSync(path.join(basePath, entry.path), { recursive: true });
                        }
                    }
                })
                .on('error', reject)
                .on('finish', () => {
                    // On Linux, the bedrock server binary needs the executable bit set.
                    // The unzipper module strips unix file modes from the zip archive.
                    if (process.platform !== 'win32') {
                        const linuxBinary = path.join(basePath, 'bedrock_server');
                        if (fs.existsSync(linuxBinary)) {
                            try {
                                fs.chmodSync(linuxBinary, 0o755);
                                console.log(`Set executable bit on ${linuxBinary}`);
                            } catch (e) {
                                console.log(`Warning: could not chmod ${linuxBinary}: ${(e as Error).message}`);
                            }
                        }
                    }

                    JSONFile.write(path.join(basePath, 'version.json'), {
                        ...version,
                        edition: MinecraftEdition.Bedrock,
                    });

                    resolve(undefined);
                });
        });

        await p;
    }
}
