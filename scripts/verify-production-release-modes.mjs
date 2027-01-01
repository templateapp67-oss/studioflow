import assert from 'node:assert/strict';
import {chmodSync,cpSync,existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {delimiter,dirname,join} from 'node:path';
import {spawnSync} from 'node:child_process';

const EXPECTED_REF='zilwgiuiygqqardzutxi';
const IS_WIN=process.platform==='win32';
const IS_CI=Boolean(process.env.CI || process.env.GITHUB_ACTIONS);

const getEnvCI=(source,key)=>{
  if(!IS_WIN) return source[key];
  const target=key.toLowerCase();
  for(const [k,v] of Object.entries(source)){
    if(k.toLowerCase()===target && v!==undefined) return v;
  }
  return undefined;
};

const setEnvCI=(target,key,value)=>{
  if(IS_WIN){
    const lower=key.toLowerCase();
    for(const existing of Object.keys(target)){
      if(existing.toLowerCase()===lower && existing!==key){
        delete target[existing];
      }
    }
  }
  if(value===undefined){
    delete target[key];
  } else {
    target[key]=String(value);
  }
};

const WIN_BASE_ENV_KEYS=[
  'APPDATA',
  'COMSPEC',
  'HOMEDRIVE',
  'HOMEPATH',
  'LOCALAPPDATA',
  'MSYSTEM',
  'PATHEXT',
  'SYSTEMDRIVE',
  'SYSTEMROOT',
  'TEMP',
  'TMP',
  'USERPROFILE',
  'WINDIR',
];

const buildCleanEnv=(overrides={},{minimal=false,pathPrefix=[]}={})=>{
  const env={};
  if(minimal){
    const basePath=getEnvCI(process.env,'PATH');
    if(basePath!==undefined) setEnvCI(env,'PATH',basePath);
    const home=getEnvCI(process.env,'HOME');
    if(home!==undefined) setEnvCI(env,'HOME',home);
    if(IS_WIN){
      for(const key of WIN_BASE_ENV_KEYS){
        const val=getEnvCI(process.env,key);
        if(val!==undefined) setEnvCI(env,key,val);
      }
    }
  } else {
    for(const [k,v] of Object.entries(process.env)){
      if(v!==undefined) setEnvCI(env,k,v);
    }
  }

  for(const [k,v] of Object.entries(overrides)){
    setEnvCI(env,k,v);
  }

  if(pathPrefix.length>0){
    const currentPath=getEnvCI(env,'PATH');
    const combined=[...pathPrefix,...(currentPath?[currentPath]:[])].join(delimiter);
    setEnvCI(env,'PATH',combined);
  }

  return env;
};

const toPosixPath=(rawPath,mountPrefix='')=>{
  if(!IS_WIN) return rawPath;
  return rawPath
    .replace(/^([A-Za-z]):[\\/]/,(_,drive)=>`${mountPrefix}/${drive.toLowerCase()}/`)
    .replace(/\\/g,'/');
};

const isSystem32Path=(candidate)=>
  IS_WIN && /[\\/]windows[\\/]system32[\\/]bash\.exe$/i.test(candidate);

const collectBashCandidates=()=>{
  const seen=new Set();
  const candidates=[];
  const add=(candidate)=>{
    if(!candidate || typeof candidate!=='string') return;
    const trimmed=candidate.trim();
    if(!trimmed) return;
    const key=IS_WIN?trimmed.toLowerCase():trimmed;
    if(seen.has(key)) return;
    seen.add(key);
    candidates.push(trimmed);
  };

  add(process.env.STUDIOFLOW_BASH);
  add(process.env.GIT_BASH);

  if(!IS_WIN){
    for(const candidate of ['/bin/bash','/usr/bin/bash','/usr/local/bin/bash','/opt/homebrew/bin/bash','bash']){
      add(candidate);
    }
    return candidates;
  }

  const addGitRoot=(root)=>{
    if(!root) return;
    add(join(root,'bin','bash.exe'));
    add(join(root,'usr','bin','bash.exe'));
  };

  // Derive Git Bash from any git.exe already on PATH (covers custom drives,
  // per-user installs, Scoop, Chocolatey, portable Git, etc.).
  const pathEntries=(getEnvCI(process.env,'PATH')||'')
    .split(delimiter)
    .map(entry=>entry.trim().replace(/^"(.*)"$/,'$1'))
    .filter(Boolean);
  const system32BashCandidates=[];
  const otherPathBashCandidates=[];

  for(const dir of pathEntries){
    const gitExe=join(dir,'git.exe');
    if(existsSync(gitExe)){
      addGitRoot(dir);
      addGitRoot(dirname(dir));
      addGitRoot(dirname(dirname(dir)));
    }
    const pathBash=join(dir,'bash.exe');
    if(existsSync(pathBash)){
      if(isSystem32Path(pathBash)) system32BashCandidates.push(pathBash);
      else otherPathBashCandidates.push(pathBash);
    }
  }

  // Standard Windows Git / MSYS2 / Cygwin locations.
  addGitRoot(join(getEnvCI(process.env,'ProgramFiles')||'C:\\Program Files','Git'));
  if(getEnvCI(process.env,'ProgramW6432')){
    addGitRoot(join(getEnvCI(process.env,'ProgramW6432'),'Git'));
  }
  addGitRoot(join(getEnvCI(process.env,'ProgramFiles(x86)')||'C:\\Program Files (x86)','Git'));
  if(getEnvCI(process.env,'LOCALAPPDATA')){
    addGitRoot(join(getEnvCI(process.env,'LOCALAPPDATA'),'Programs','Git'));
  }
  if(getEnvCI(process.env,'USERPROFILE')){
    addGitRoot(join(getEnvCI(process.env,'USERPROFILE'),'AppData','Local','Programs','Git'));
    addGitRoot(join(getEnvCI(process.env,'USERPROFILE'),'scoop','apps','git','current'));
  }
  if(getEnvCI(process.env,'ChocolateyInstall')){
    addGitRoot(join(getEnvCI(process.env,'ChocolateyInstall'),'lib','git','tools'));
  }
  addGitRoot('C:\\Git');
  add('C:\\msys64\\usr\\bin\\bash.exe');
  add('C:\\cygwin64\\bin\\bash.exe');

  for(const candidate of otherPathBashCandidates) add(candidate);
  for(const candidate of system32BashCandidates) add(candidate);
  add('bash');
  return candidates;
};

const detectMountPrefix=(pwdOutput)=>{
  if(!IS_WIN) return '';
  const trimmed=(pwdOutput||'').trim();
  if(/^\/mnt\/[a-z](\/|$)/i.test(trimmed)) return '/mnt';
  if(/^\/cygdrive\/[a-z](\/|$)/i.test(trimmed)) return '/cygdrive';
  return '';
};

const resolveBashRuntime=()=>{
  const probeScript='[[ "${STUDIOFLOW_BASH_PROBE:-}" == "ok" ]] && [[ "${STUDIOFLOW_CRLF_PROBE:-}" == $\'\\tok\\r\\n\' ]] && pwd';
  const probed=[];

  for(const candidate of collectBashCandidates()){
    if(/[\\/]/.test(candidate) && !existsSync(candidate)) continue;
    probed.push(candidate);

    const baseEnv=buildCleanEnv({
      STUDIOFLOW_BASH_PROBE:'ok',
      STUDIOFLOW_CRLF_PROBE:'\tok\r\n',
    },{minimal:true});

    let res=spawnSync(candidate,['-euo','pipefail','-c',probeScript],{
      env:baseEnv,
      encoding:'utf8',
      windowsHide:true,
    });
    if(!res.error && res.status===0){
      const mountPrefix=detectMountPrefix(res.stdout);
      return {
        bin:candidate,
        isWsl:false,
        toBashPath:(rawPath)=>toPosixPath(rawPath,mountPrefix),
      };
    }

    if(IS_WIN && (isSystem32Path(candidate) || candidate==='bash')){
      const wslEnv=buildCleanEnv({
        STUDIOFLOW_BASH_PROBE:'ok',
        STUDIOFLOW_CRLF_PROBE:'\tok\r\n',
        WSLENV:'STUDIOFLOW_BASH_PROBE:STUDIOFLOW_CRLF_PROBE',
      },{minimal:true});
      res=spawnSync(candidate,['-euo','pipefail','-c',probeScript],{
        env:wslEnv,
        encoding:'utf8',
        windowsHide:true,
      });
      if(!res.error && res.status===0){
        const mountPrefix=detectMountPrefix(res.stdout)||'/mnt';
        return {
          bin:candidate,
          isWsl:true,
          toBashPath:(rawPath)=>toPosixPath(rawPath,mountPrefix),
        };
      }
    }
  }

  return {bin:null,isWsl:false,toBashPath:(rawPath)=>toPosixPath(rawPath),probed};
};

const formatSpawnFailure=(res)=>{
  const parts=[];
  if(res.error) parts.push(`error=${res.error.code||res.error.message}`);
  parts.push(`status=${res.status}`);
  if(res.signal) parts.push(`signal=${res.signal}`);
  const detail=`${res.stdout??''}\n${res.stderr??''}`.trim();
  if(detail) parts.push(detail);
  return parts.join('; ');
};

const runBash=(runtime,args,overrides={},{minimal=false,pathPrefix=[],wslEnvKeys=[]}={})=>{
  const mergedOverrides={...overrides};
  if(runtime.isWsl && wslEnvKeys.length>0){
    const existing=getEnvCI(process.env,'WSLENV');
    mergedOverrides.WSLENV=[...(existing?[existing]:[]),...wslEnvKeys].join(':');
  }
  const env=buildCleanEnv(mergedOverrides,{minimal,pathPrefix});
  return spawnSync(runtime.bin,args,{env,encoding:'utf8',windowsHide:true});
};

const bashRuntime=resolveBashRuntime();
if(!bashRuntime.bin && (!IS_WIN || IS_CI || process.env.STUDIOFLOW_REQUIRE_BASH === '1')){
  assert.fail(
    `Could not locate a working GNU bash binary for release-mode shell verification (probed: ${bashRuntime.probed.join(', ') || 'none'}).`
  );
}

const workflow=readFileSync('.github/workflows/production.yml','utf8').replace(/\r\n?/g,'\n');
const dispatch=workflow.split('  workflow_dispatch:\n')[1].split('\nconcurrency:')[0];
assert(dispatch.includes('type: choice') && dispatch.includes('default: dry_run'));
assert(!dispatch.includes('type: boolean'),'release operations must be mutually exclusive in the UI');
assert(!/inputs\.(apply|deploy_only)\b/.test(workflow),'remove legacy conflicting boolean inputs');
const options=[...dispatch.matchAll(/^          - (.+)$/gm)].map(m=>m[1]);
assert.deepEqual(options,['dry_run','apply_and_deploy','deploy_only']);

const expression=(job)=>{
  const section=workflow.split(`\n  ${job}:\n`)[1];
  assert(section,`Missing ${job} job`);
  return section.split('    if: >-\n')[1].split('    runs-on:')[0].trim();
};
// GitHub's expressions here deliberately use the JS-compatible comparison
// subset. Exercise the actual folded job conditions, not a separate model.
const run=(job,event,mode,changed,migrate='success',ci='success',changes='success',ref='refs/heads/main',pending='0',edgeDeploy='success',functionChanged=false,configured='true')=>{
  const github={ref,event_name:event};
  const inputs={release_mode:mode};
  const needs={
    ci:{result:ci},
    changes:{result:changes,outputs:{migrations_changed:String(changed),subscription_function_changed:String(functionChanged)}},
    migrate:{result:migrate,outputs:{pending_migrations:pending,supabase_configured:configured}},
    deploy_subscription_function:{result:edgeDeploy},
  };
  return new Function('github','inputs','needs','always',`return (${expression(job)});`)(github,inputs,needs,()=>true);
};
assert(run('migrate','workflow_dispatch','dry_run',false));
assert(!run('deploy','workflow_dispatch','dry_run',false));
assert(run('migrate','workflow_dispatch','apply_and_deploy',false));
assert(run('deploy','workflow_dispatch','apply_and_deploy',false));
assert(!run('deploy','workflow_dispatch','apply_and_deploy',false,'success','success','success','refs/heads/main','0','skipped',false,'false'), 'Render release must refuse unconfigured Supabase credentials');
assert(!run('deploy','push',undefined,false,'success','success','success','refs/heads/main','0','skipped',false,'false'), 'Render automatic release must refuse unconfigured Supabase credentials');
assert(!run('deploy','workflow_dispatch','apply_and_deploy',false,'failure'));
assert(!run('deploy','workflow_dispatch','apply_and_deploy',false,'success','failure'));
assert(run('migrate','workflow_dispatch','deploy_only',false));
assert(run('deploy','workflow_dispatch','deploy_only',false));
assert(!run('deploy','workflow_dispatch','deploy_only',false,'skipped'), 'deploy_only must verify remote history');
assert(!run('deploy','workflow_dispatch','deploy_only',false,'success','failure'), 'deploy_only must require passing CI');
assert(!run('deploy','workflow_dispatch','deploy_only',false,'success','success','failure'), 'deploy_only must require successful change detection');
assert(!run('deploy','workflow_dispatch','deploy_only',false,'failure'), 'deploy_only must not bypass a failed migration job');
assert(!run('deploy','workflow_dispatch','deploy_only',false,'success','success','success','refs/heads/arena/test'), 'manual release must never deploy a non-main ref');
assert(!run('migrate','workflow_dispatch','apply_and_deploy',false,'success','success','success','refs/heads/arena/test'), 'manual apply must never run on a non-main ref');
assert(!run('migrate','workflow_dispatch','invalid',false));
assert(!run('deploy','workflow_dispatch','invalid',false,'skipped'));
assert(run('migrate','push',undefined,true));
assert(run('deploy_subscription_function','push',undefined,false,'success','success','success','refs/heads/main','0','skipped',true,'true'),
  'changed subscription function deploys after CI and a zero-pending-migration preflight');
assert(run('deploy_subscription_function','push',undefined,false,'success','success','success','refs/heads/main','0','skipped',false,'true'),
  'an unchanged subscription function still records the checked release decision');
assert(!run('deploy_subscription_function','push',undefined,false,'failure','success','success','refs/heads/main','0','skipped',true,'true'),
  'subscription Edge deploy is blocked when remote migration validation fails');
assert(!run('deploy_subscription_function','push',undefined,false,'success','success','success','refs/heads/main','4','skipped',true,'true'),
  'subscription Edge deploy is blocked when migrations are pending');
assert(!run('deploy_subscription_function','push',undefined,false,'success','success','success','refs/heads/main','0','skipped',true,'false'),
  'subscription Edge deploy is blocked when Supabase credentials are unconfigured');
assert(!run('deploy_subscription_function','workflow_dispatch','apply_and_deploy',false,'success','success','success','refs/heads/main','0','skipped',true,'true'),
  'manual all-function release remains on its existing protected path');
assert(run('deploy','push',undefined,false,'success','success','success','refs/heads/main','0','success',true,'true'),
  'Render Production waits for a changed subscription function to deploy first');
assert(!run('deploy','push',undefined,false,'success','success','success','refs/heads/main','0','failure',true,'true'),
  'Render Production is blocked when the required Edge Function deployment fails');
assert(run('deploy','push',undefined,false,'success','success','success','refs/heads/main','0','success',false,'true'),
  'website-only releases proceed after the verified no-deploy decision');
assert(!run('deploy','push',undefined,false,'success','success','success','refs/heads/main','0','skipped',false,'true'),
  'automatic Render deploy requires a successful subscription release check');
assert(run('migrate','push',undefined,false,'success','failure'),
  'remote migration preflight must still run when application CI fails');
assert(run('migrate','workflow_dispatch','dry_run',false,'success','failure'),
  'manual read-only dry-run must still run when application CI fails');
assert(!run('migrate','push',undefined,false,'success','success','failure'),
  'migration preflight must stop when the independent change-detection job fails');
assert(!run('deploy','push',undefined,true,'success'));
assert(run('migrate','push',undefined,false));
assert(run('deploy','push',undefined,false,'success'));
assert(!run('deploy','push',undefined,false,'failure'));
for(const pending of ['3','']){
  assert(!run('deploy','push',undefined,false,'success','success','success','refs/heads/main',pending));
  assert(!run('deploy','workflow_dispatch','deploy_only',false,'success','success','success','refs/heads/main',pending));
  assert(run('deploy','workflow_dispatch','apply_and_deploy',false,'success','success','success','refs/heads/main',pending));
}

// Run the actual change-detection shell with a mocked git command. A failed
// diff must fail the changes job, not masquerade as a code-only release.
if(bashRuntime.bin){
  const detectStep=workflow.split('- name: Detect changed migration files')[1].split('\n  migrate:')[0];
  const detectShell=detectStep.split('        run: |\n')[1].split('\n').map(line=>line.replace(/^          /,'')).join('\n');
  const tempDir=mkdtempSync(join(tmpdir(),'studioflow-detect-'));
  try{
    const outputPath=join(tempDir,'output');
    for(const [label,gitBody,expectedStatus,expectedOutput] of [
      ['unchanged', 'return 0', 0, 'migrations_changed=false'],
      ['changed', "printf '%s\\n' supabase/migrations/example.sql", 0, 'migrations_changed=true'],
      ['git failure', 'return 128', 128, ''],
    ]){
      writeFileSync(outputPath,'');
      const result=runBash(bashRuntime,['-euo','pipefail','-c',`git() { ${gitBody}; }\n${detectShell}`],
        {BEFORE_SHA:'before',GITHUB_SHA:'after',GITHUB_OUTPUT:bashRuntime.toBashPath(outputPath)},
        {wslEnvKeys:['BEFORE_SHA','GITHUB_SHA','GITHUB_OUTPUT']});
      const output=readFileSync(outputPath,'utf8');
      assert.equal(result.status,expectedStatus,`${label}: ${formatSpawnFailure(result)}`);
      if(expectedOutput) assert(output.includes(expectedOutput),`${label} must output ${expectedOutput}`);
      else assert(!output.includes('migrations_changed=false'), 'git failure must never report a code-only change');
    }
  } finally { rmSync(tempDir,{recursive:true,force:true}); }
}

for(const label of ['Apply production migrations','Deploy reviewed Edge Functions']){
  const step=workflow.split('- name: '+label)[1].split('\n      - ')[0].split('\n  deploy:')[0];
  assert(step.includes("if: github.event_name == 'workflow_dispatch' && inputs.release_mode == 'apply_and_deploy'"));
}
const ciGate=workflow.split('- name: Require CI success before production apply')[1]?.split('\n      - ')[0];
assert(ciGate && ciGate.includes("needs.ci.result != 'success'"),
  'manual production apply must be blocked when required CI has not passed');
assert(ciGate.indexOf('echo "::error::')>=0 && ciGate.includes('exit 1'),
  'blocked apply must report a clear error and stop the job');

const ownerReviewGate=workflow.split('- name: Block production apply while owner-review migrations remain')[1]?.split('\n      - ')[0];
assert(ownerReviewGate, 'manual apply must have an owner-review migration gate');
assert(ownerReviewGate.includes('PENDING_OWNER_REVIEW_COUNT') && ownerReviewGate.includes('PENDING_OWNER_REVIEW_VERSIONS'));
const ownerReviewShell=ownerReviewGate.split('        run: |\n')[1].split('\n').map(line=>line.replace(/^          /,'')).join('\n');
if(bashRuntime.bin){
  for(const [count,versions,expectedStatus] of [
    ['0','',0],
    ['2','20261210120300,20261210120400',1],
    ['', '20261210120300,20261210120400',1],
  ]){
    const result=runBash(bashRuntime,['-euo','pipefail','-c',ownerReviewShell],
      {PENDING_OWNER_REVIEW_COUNT:count,PENDING_OWNER_REVIEW_VERSIONS:versions},
      {wslEnvKeys:['PENDING_OWNER_REVIEW_COUNT','PENDING_OWNER_REVIEW_VERSIONS']});
    assert.equal(result.status,expectedStatus,
      `owner-review apply gate mismatch for count=${JSON.stringify(count)} (${formatSpawnFailure(result)})`);
    if(count==='2') assert.match(`${result.stdout}\n${result.stderr}`,/20261210120300,20261210120400/);
  }
}

const validation=workflow.split('- name: Validate manual release mode')[1].split('\n      - ')[0];
const shell=validation.split('        run: |\n')[1].split('\n').map(line=>line.replace(/^          /,'')).join('\n');
assert(shell.includes('dry_run|apply_and_deploy|deploy_only) ;;') && shell.includes('exit 1'),
  'manual release mode validation must allow only the three reviewed choices');
if(bashRuntime.bin){
  // Explicitly model the dispatch ref rather than inheriting the PR runner's
  // GITHUB_REF. Only main may deploy; the reviewed subscription branch may
  // perform a protected dry-run, and every other ref must fail closed.
  for(const ref of ['refs/heads/main','refs/heads/feat/subscriptions-phase02','refs/heads/unreviewed','refs/pull/236/merge','refs/tags/v1','']){
    for(const mode of [...options,'invalid','true','']){
      const result=runBash(bashRuntime,['-eu','-c',shell],{RELEASE_MODE:mode,GITHUB_REF:ref},{wslEnvKeys:['RELEASE_MODE','GITHUB_REF']});
      const allowed=options.includes(mode) && (ref==='refs/heads/main' || (ref==='refs/heads/feat/subscriptions-phase02' && mode==='dry_run'));
      assert.equal(
        result.status===0,
        allowed,
        `Release validation mismatch for ${JSON.stringify({ref,mode})} (${formatSpawnFailure(result)})`
      );
    }
  }
}

// --- Supabase project-reference validation, whitespace normalization, and propagation ---
const deployFunctionJob=workflow.split('\n  deploy_subscription_function:\n')[1].split('\n  deploy:\n')[0];
assert(deployFunctionJob.includes("environment:\n      name: production-db"), 'Edge deploy uses the protected production-db environment');
assert(deployFunctionJob.includes("supabase functions deploy studioflow-subscriptions"), 'only the subscription Edge Function is deployed on this path');
assert.equal(deployFunctionJob.match(/^          SUPABASE_PROJECT_REF: (\S+)$/m)?.[1], EXPECTED_REF,
  'automatic subscription release must target the same reviewed production project as migration validation');
assert(!deployFunctionJob.includes("db push"), 'Edge deploy has no database write step');
assert(deployFunctionJob.includes("needs.migrate.outputs.pending_migrations == '0'"), 'Edge deploy waits for clean migration history');
const decisionStep=deployFunctionJob.split('- name: Verify subscription release decision')[1]?.split('\n      - ')[0];
assert(decisionStep, 'subscription release check must execute an explicit deployment decision');
assert.equal(
  (deployFunctionJob.match(/if: steps\.release_decision\.outputs\.deploy == 'true'/g)||[]).length,3,
  'checkout, CLI installation and deployment only run when the release decision requires a deploy',
);
if(bashRuntime.bin){
  const decisionShell=decisionStep.split('        run: |\n')[1].split('\n').map(line=>line.replace(/^          /,'')).join('\n');
  const dir=mkdtempSync(join(tmpdir(),'studioflow-subscription-release-'));
  try{
    const output=join(dir,'output'), summary=join(dir,'summary');
    for(const changed of ['true','false','']){
      writeFileSync(output,'');
      writeFileSync(summary,'');
      const result=runBash(bashRuntime,['-eu','-c',decisionShell],{
        SUBSCRIPTION_FUNCTION_CHANGED:changed,GITHUB_OUTPUT:output,GITHUB_STEP_SUMMARY:summary,
      },{wslEnvKeys:['GITHUB_OUTPUT/p','GITHUB_STEP_SUMMARY/p']});
      assert.equal(result.status,changed ? 0 : 1,formatSpawnFailure(result));
      assert.equal(readFileSync(output,'utf8'),changed ? 'deploy='+changed+'\n' : '');
      if(changed==='false') assert.match(readFileSync(summary,'utf8'),/No source changes require a deploy/);
    }
  } finally{
    rmSync(dir,{recursive:true,force:true});
  }
}

const migrateJob=workflow.split('\n  migrate:\n')[1].split('\n  deploy_subscription_function:\n')[0];
assert(migrateJob.includes('environment:\n      name: production-db'),'migrate job must target production-db environment');
const reviewedEnvMatch=migrateJob.match(/^    env:\n      REVIEWED_SUPABASE_PROJECT_REF: (\S+)$/m);
assert(reviewedEnvMatch,'migrate job must declare REVIEWED_SUPABASE_PROJECT_REF');
assert.equal(reviewedEnvMatch[1],EXPECTED_REF);

const getMigrateStep=(labelPrefix)=>{
  const after=migrateJob.split(`- name: ${labelPrefix}`)[1];
  assert(after,`Missing migrate step: ${labelPrefix}`);
  return after.split('\n      - ')[0];
};

const credStep=getMigrateStep('Validate Supabase migration credentials');
assert(credStep.includes('id: supabase_credentials'),'credential validation step must expose step id');
assert(credStep.includes('SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}'));
assert(credStep.includes('SUPABASE_DB_PASSWORD: ${{ secrets.SUPABASE_DB_PASSWORD }}'));
assert(!migrateJob.includes('secrets.SUPABASE_DB_URL'), 'production must not require a second copy of the password');
assert(credStep.includes('SUPABASE_PROJECT_REF_VAR: ${{ vars.SUPABASE_PROJECT_REF }}'));
assert(credStep.includes('SUPABASE_PROJECT_REF_SECRET: ${{ secrets.SUPABASE_PROJECT_REF }}'));

const credShell=credStep.split('        run: |\n')[1].split('\n').map(line=>line.replace(/^          /,'')).join('\n');

assert.doesNotMatch(migrateJob, /\bsupabase\s+link\b/, 'Hosted commands use explicit project refs from a clean checkout');
const parityStep=getMigrateStep('Require zero tracked production schema dependencies before release');
assert(parityStep.includes("REQUIRE_ZERO_TRACKED_SCHEMA_DEBT: '1'"),
  'the production release parity step must fail closed while any tracked dependency debt remains');
assert(parityStep.includes('SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}'));
assert(parityStep.includes('SUPABASE_DB_PASSWORD: ${{ secrets.SUPABASE_DB_PASSWORD }}'));
assert(parityStep.includes('SUPABASE_EXPECTED_PROJECT_REF: ${{ env.REVIEWED_SUPABASE_PROJECT_REF }}'));
assert(parityStep.includes('run: node scripts/verify-production-schema-parity.mjs --discover-pooler'),
  'the release gate must run the source-derived production schema parity checker');
assert(parityStep.includes("steps.supabase_credentials.outputs.configured == 'true'"),
  'the release parity step must only run after credentials validate');
assert(migrateJob.indexOf('Require zero tracked production schema dependencies before release')
  < migrateJob.indexOf('Deploy reviewed Edge Functions (manual apply_and_deploy only)'),
  'strict schema parity must run before any reviewed Edge Function deployment');
const paymentsDeployStep=getMigrateStep('Deploy changed StudioFlow payments Edge Function (manual apply_and_deploy only)');
assert(paymentsDeployStep.includes("if: github.event_name == 'workflow_dispatch' && inputs.release_mode == 'apply_and_deploy'"));
assert(paymentsDeployStep.includes('supabase functions deploy studioflow-payments'));
assert(migrateJob.indexOf('Apply production migrations (manual apply_and_deploy only)')
  < migrateJob.indexOf('Deploy changed StudioFlow payments Edge Function (manual apply_and_deploy only)'),
  'the changed payments Edge Function must deploy only after approved production migrations');
const paymentsHealthStep=getMigrateStep('Verify deployed StudioFlow payments health (read-only)');
assert(paymentsHealthStep.includes('node scripts/production-studioflow-payments-health.mjs'));
assert(paymentsHealthStep.includes("if: github.event_name == 'workflow_dispatch' && inputs.release_mode == 'apply_and_deploy'"));
const paymentsHealthScript=readFileSync('scripts/production-studioflow-payments-health.mjs','utf8');
assert(paymentsHealthScript.includes("assert.equal(projectRef,'zilwgiuiygqqardzutxi'"));
assert(paymentsHealthScript.includes("body?.configured,true"));
assert(paymentsHealthScript.includes("body?.webhookConfigured,true"));
assert(paymentsHealthScript.includes("body?.webCheckout?.online,true"));
assert(migrateJob.indexOf('Deploy changed StudioFlow payments Edge Function (manual apply_and_deploy only)')
  < migrateJob.indexOf('Verify deployed StudioFlow payments health (read-only)'),
  'the read-only payments health check must run after the Edge Function deploy');

const hostedSteps=[
  'Verify local and remote Supabase migration history',
  'Preflight required private StudioFlow schemas',
  'Migration dry-run (remote production database)',
  'Apply production migrations (manual apply_and_deploy only)',
  'Deploy reviewed Edge Functions (manual apply_and_deploy only)',
  'Deploy changed StudioFlow payments Edge Function (manual apply_and_deploy only)',
];
for(const stepName of hostedSteps){
  assert(migrateJob.indexOf('Validate Supabase migration credentials')<migrateJob.indexOf(stepName),
    `${stepName} must run only after Validate Supabase migration credentials`);
  const stepBlock=getMigrateStep(stepName);
  assert(stepBlock.includes('SUPABASE_PROJECT_REF: ${{ steps.supabase_credentials.outputs.project_ref }}'),
    `${stepName} must use validated steps.supabase_credentials.outputs.project_ref`);
  assert(!stepBlock.includes('secrets.SUPABASE_PROJECT_REF'),
    `${stepName} must not reuse raw secrets.SUPABASE_PROJECT_REF`);
  assert(!stepBlock.includes('vars.SUPABASE_PROJECT_REF'),
    `${stepName} must not bypass validation with raw vars.SUPABASE_PROJECT_REF`);
  // Hosted steps must never run against an unconfigured production-db
  // environment: the credential step skips (configured=false) instead of
  // failing, so every hosted operation is gated on configured == 'true'.
  assert(stepBlock.includes(`steps.supabase_credentials.outputs.configured == 'true'`),
    `${stepName} must be gated on steps.supabase_credentials.outputs.configured == 'true'`);
}
// The unconfigured skip must be a clean skip: no error annotation, an explicit
// configured=false output, a summary entry, and exit 0.
assert(credShell.includes('::warning::'),'unconfigured credentials must warn instead of failing');
assert(!credShell.includes('::error::The production-db environment did not provide'),
  'missing production-db credentials must not be reported as an error');
assert(credShell.includes(`echo "configured=false" >> "$GITHUB_OUTPUT"`),
  'missing credentials must output configured=false');
assert(credShell.includes(`echo "configured=true" >> "$GITHUB_OUTPUT"`),
  'validated credentials must output configured=true');
assert(credShell.includes('GITHUB_STEP_SUMMARY'),'unconfigured skip must write a job summary');

// Diagnostics must never hardcode the literal project ref in an echo, otherwise
// GitHub masks it inside a whitespace-padded secret and the log hides the cause.
const echoLines=credShell.split('\n').filter(line=>/^\s*echo\s/.test(line));
assert(echoLines.length>0);
for(const line of echoLines){
  assert(!line.includes(EXPECTED_REF),
    `validation log lines must not hardcode the reviewed ref (GitHub masks it when a secret is "${'\\t'}${EXPECTED_REF}"): ${line.trim()}`);
}
// The target-project guard itself must still compare against the literal ref.
assert(credShell.includes(`"$SUPABASE_PROJECT_REF" != "${EXPECTED_REF}"`),'target-project guard must stay literal');

if(bashRuntime.bin){
  const tempRoot=mkdtempSync(join(tmpdir(),'studioflow-prod-ref-'));
  try {
    const TOKEN_SENTINEL='opaque_access_token_test_sentinel_not_a_credential';
    const PASS_SENTINEL='db_secret_password_sentinel_do_not_print';
    const DB_URL_SENTINEL=`postgresql://postgres.${EXPECTED_REF}:fixture-password@aws-0-us-east-1.pooler.supabase.com:5432/postgres`;
    const WRONG_SECRET_SENTINEL='gsahfgwhhpjwtpmhozkm';

    const runCredValidation=(overrides={})=>{
      const outFile=join(tempRoot,`github-output-${Math.random().toString(36).slice(2)}.txt`);
      writeFileSync(outFile,'','utf8');
      const credOverrides={
        GITHUB_OUTPUT:bashRuntime.toBashPath(outFile),
        REVIEWED_SUPABASE_PROJECT_REF:reviewedEnvMatch[1],
        SUPABASE_ACCESS_TOKEN:TOKEN_SENTINEL,
        SUPABASE_DB_PASSWORD:PASS_SENTINEL,
        SUPABASE_DB_URL:DB_URL_SENTINEL,
        SUPABASE_PROJECT_REF_VAR:'',
        SUPABASE_PROJECT_REF_SECRET:'',
        ...overrides,
      };
      const res=runBash(bashRuntime,['-c',credShell],credOverrides,{
        minimal:true,
        wslEnvKeys:[
          'GITHUB_OUTPUT',
          'REVIEWED_SUPABASE_PROJECT_REF',
          'SUPABASE_ACCESS_TOKEN',
          'SUPABASE_DB_PASSWORD',
          'SUPABASE_DB_URL',
          'SUPABASE_PROJECT_REF_VAR',
          'SUPABASE_PROJECT_REF_SECRET',
        ],
      });
      const combined=`${res.stdout??''}\n${res.stderr??''}`;
      assert(!combined.includes(TOKEN_SENTINEL),'must never print SUPABASE_ACCESS_TOKEN');
      assert(!combined.includes(PASS_SENTINEL),'must never print SUPABASE_DB_PASSWORD');
      assert(!combined.includes(DB_URL_SENTINEL),'must never print SUPABASE_DB_URL');
      if(credOverrides.SUPABASE_PROJECT_REF_SECRET && !credOverrides.SUPABASE_PROJECT_REF_SECRET.includes(EXPECTED_REF)){
        const trimmedSecret=credOverrides.SUPABASE_PROJECT_REF_SECRET.trim();
        if(trimmedSecret){
          assert(!combined.includes(trimmedSecret),'must never print wrong secret project ref value');
        }
      }
      const outputContent=readFileSync(outFile,'utf8');
      return {status:res.status,stdout:res.stdout,stderr:res.stderr,combined,outputContent,detail:formatSpawnFailure(res)};
    };

    // 1. Valid references succeed across reviewed config, GitHub variable, GitHub secret, and surrounding whitespace.
    for(const [label,overrides,expectWarning] of [
      ['reviewed workflow default (no project-ref secret required)',{},false],
      ['exact vars.SUPABASE_PROJECT_REF',{SUPABASE_PROJECT_REF_VAR:EXPECTED_REF},false],
      ['exact secrets.SUPABASE_PROJECT_REF',{SUPABASE_PROJECT_REF_SECRET:EXPECTED_REF},false],
      ['leading tab in secrets.SUPABASE_PROJECT_REF (Run #22 pattern)',{SUPABASE_PROJECT_REF_SECRET:`\t${EXPECTED_REF}`},'leading tab'],
      ['trailing CRLF in secrets.SUPABASE_PROJECT_REF',{SUPABASE_PROJECT_REF_SECRET:`${EXPECTED_REF}\r\n`},'trailing CR,LF'],
      ['surrounding spaces/tabs/CRLF in vars.SUPABASE_PROJECT_REF',{SUPABASE_PROJECT_REF_VAR:` \t\r\n${EXPECTED_REF}\r\n\t `},'leading tab,CR,LF,space and trailing tab,CR,LF,space'],
      ['consistent vars and whitespace-padded secret',{SUPABASE_PROJECT_REF_VAR:EXPECTED_REF,SUPABASE_PROJECT_REF_SECRET:`\t${EXPECTED_REF}\n`},'leading tab and trailing LF'],
    ]){
      const res=runCredValidation(overrides);
      assert.equal(res.status,0,`${label} should succeed: ${res.detail}`);
      assert.equal(res.outputContent,`project_ref=${EXPECTED_REF}\nconfigured=true\n`,`${label} must emit exact clean project_ref + configured=true output`);
      if(expectWarning){
        assert(res.combined.includes('::warning::') && res.combined.includes(expectWarning),
          `${label} should warn about ${expectWarning}, got: ${res.combined}`);
      } else {
        assert(!res.combined.includes('::warning::'),`${label} should not warn when already clean: ${res.combined}`);
      }
    }

    // 2. Wrong references, internal whitespace, whitespace-only values and conflicts fail before hosted operations.
    for(const [label,overrides,expectedSnippet] of [
      ['wrong secret ref without whitespace',{SUPABASE_PROJECT_REF_SECRET:WRONG_SECRET_SENTINEL},'no surrounding whitespace was found; the stored value is a different reference'],
      ['wrong secret ref WITH leading tab and CRLF',{SUPABASE_PROJECT_REF_SECRET:`\t${WRONG_SECRET_SENTINEL}\r\n`},'even after trimming leading tab and trailing CR,LF. Stored value is a different reference, not merely surrounding whitespace'],
      ['wrong vars ref without whitespace',{SUPABASE_PROJECT_REF_VAR:'otherprojectref12345'},'vars.SUPABASE_PROJECT_REF does not match'],
      ['full Supabase URL instead of project ref',{SUPABASE_PROJECT_REF_SECRET:`\thttps://${EXPECTED_REF}.supabase.co\r\n`},'Configure only the 20-character project reference ID, not a Supabase URL or hostname'],
      ['internal space in project ref',{SUPABASE_PROJECT_REF_SECRET:'zilwgiuiyg qqardzutxi'},'contains internal whitespace'],
      ['internal tab in project ref',{SUPABASE_PROJECT_REF_SECRET:'zilwgiuiyg\tqqardzutxi'},'contains internal whitespace'],
      ['internal newline / multiline in project ref',{SUPABASE_PROJECT_REF_SECRET:`${EXPECTED_REF}\n${WRONG_SECRET_SENTINEL}`},'contains internal whitespace'],
      ['surrounding + internal whitespace',{SUPABASE_PROJECT_REF_VAR:`\tzilwgiuiyg qqardzutxi\r\n`},'contains internal whitespace'],
      ['whitespace-only tab secret',{SUPABASE_PROJECT_REF_SECRET:'\t'},'contains only whitespace'],
      ['whitespace-only CRLF/spaces var',{SUPABASE_PROJECT_REF_VAR:'  \r\n\t '},'contains only whitespace'],
      ['conflicting valid var + wrong secret',{SUPABASE_PROJECT_REF_VAR:EXPECTED_REF,SUPABASE_PROJECT_REF_SECRET:WRONG_SECRET_SENTINEL},'vars.SUPABASE_PROJECT_REF is valid, but secrets.SUPABASE_PROJECT_REF conflicts'],
      ['conflicting wrong var + valid secret',{SUPABASE_PROJECT_REF_VAR:'wrongprojectref00000',SUPABASE_PROJECT_REF_SECRET:EXPECTED_REF},'SUPABASE_PROJECT_REF in vars.SUPABASE_PROJECT_REF does not match'],
      ['tampered REVIEWED_SUPABASE_PROJECT_REF with unset overrides',{REVIEWED_SUPABASE_PROJECT_REF:'arbitraryproject0000'},'does not match this repository\'s reviewed StudioFlow project'],
    ]){
      const res=runCredValidation(overrides);
      assert.notEqual(res.status,0,`${label} must fail`);
      assert.equal(res.outputContent,'',`${label} must not emit project_ref output on failure`);
      assert(res.combined.includes(expectedSnippet),`${label} expected "${expectedSnippet}", got: ${res.detail}`);
    }

    // 2b. A production-db environment without any required migration credential
    // is an unconfigured release target, not a broken one: the step must skip
    // with a warning (exit 0, configured=false, no project_ref output) so all
    // hosted operations are gated off. A misconfigured-but-present project ref
    // still fails through case 2 above.
    for(const [label,overrides,expectedSnippet] of [
      ['missing SUPABASE_ACCESS_TOKEN',{SUPABASE_ACCESS_TOKEN:''},'did not provide SUPABASE_ACCESS_TOKEN'],
      ['missing SUPABASE_DB_PASSWORD',{SUPABASE_DB_PASSWORD:''},'did not provide SUPABASE_DB_PASSWORD'],
      ['missing all required migration credentials',{SUPABASE_ACCESS_TOKEN:'',SUPABASE_DB_PASSWORD:'',SUPABASE_DB_URL:''},'did not provide SUPABASE_ACCESS_TOKEN, SUPABASE_DB_PASSWORD'],
    ]){
      const res=runCredValidation(overrides);
      assert.equal(res.status,0,`${label} must skip cleanly instead of failing: ${res.detail}`);
      assert(res.outputContent.includes('configured=false\n'),
        `${label} must output configured=false so the hosted steps stay skipped, got: ${res.outputContent}`);
      assert(!res.outputContent.includes('project_ref='),
        `${label} must not emit project_ref output, got: ${res.outputContent}`);
      assert(res.combined.includes('::warning::'),`${label} must warn about the skipped check: ${res.combined}`);
      assert(res.combined.includes(expectedSnippet),`${label} expected "${expectedSnippet}", got: ${res.detail}`);
      assert(!res.combined.includes('::error::'),`${label} must not report an error annotation: ${res.combined}`);
    }

    const withoutDuplicateUrl = runCredValidation({ SUPABASE_DB_URL: '' });
    assert.equal(withoutDuplicateUrl.status, 0);
    assert(withoutDuplicateUrl.outputContent.includes('configured=true\n'), 'existing protected token/password suffice; duplicate URI is unnecessary');

    // 3. End-to-end propagation: normalize "\tzilwgiuiygqqardzutxi\r\n" once and execute every hosted step's shell command against a mock supabase CLI.
    // Keep the mock implementation in an explicit .cjs file invoked via a POSIX
    // shim so Node 26+ never rejects an extensionless CommonJS script if an
    // ancestor directory of tmpdir() has "type": "module", and so Windows paths
    // with spaces (e.g. C:\Program Files\nodejs\node.exe) execute reliably.
    const binDir=join(tempRoot,'bin');
    const callsFile=join(tempRoot,'supabase-calls.jsonl');
    mkdirSync(binDir,{recursive:true});
    const mockSupabaseCjs=join(binDir,'supabase.cjs');
    writeFileSync(mockSupabaseCjs,`const fs = require('node:fs');
const argv = process.argv.slice(2);
fs.appendFileSync(process.env.MOCK_SUPABASE_LOG, JSON.stringify({
  argv,
  envRef: process.env.SUPABASE_PROJECT_REF,
}) + '\\n');
if(argv[0] === 'db' && argv[1] === 'query'){
  process.stdout.write('schema_preflight\\nPASS: required private schemas exist\\n');
}
if(argv[0] === 'migration' && argv[1] === 'list'){
  const versions = fs.readdirSync('supabase/migrations')
    .filter(name => /^\\d{14}_.+\\.sql$/.test(name))
    .map(name => name.slice(0,14))
    .sort();
  const history = JSON.parse(fs.readFileSync('docs/integrations/restored-supabase-history.json', 'utf8'));
  const supplementalPending = JSON.parse(fs.readFileSync('docs/integrations/release-pending-migrations.json', 'utf8'));
  const observedProduction = JSON.parse(fs.readFileSync('docs/integrations/observed-production-migration-applications.json', 'utf8'));
  const observedApplied = new Set((observedProduction.migrations || []).map(record => record.version));
  // Assert the observation manifest is non-empty and internally consistent, not
  // that it equals a frozen four-item list. Hard-coding the versions meant the
  // manifest could only ever grow by editing this string, and the previous four
  // were exactly the versions reachable through the narrow CLI evidence path --
  // which is how 293 applied migrations went unrecorded.
  if (observedApplied.size === 0) {
    throw new Error('the observation manifest records no production applications');
  }
  for (const record of observedProduction.migrations || []) {
    if (!versions.includes(record.version)) {
      throw new Error('observed production application has no local source: ' + record.file);
    }
  }
  const pending = new Set([
    ...(history.release_pending_migrations || []),
    ...(supplementalPending.migrations || []),
  ].map(record => record.file.split('_', 1)[0]).filter(version => !observedApplied.has(version)));
  const rows = [
    'LOCAL | REMOTE | TIME (UTC)',
    '------|--------|----------',
    ...versions.map(version => {
      const tick = String.fromCharCode(96);
      const migration = tick + version + tick;
      const remote = observedApplied.has(version) || !pending.has(version) ? migration : '';
      const appliedAt = pending.has(version) ? '' : tick + '2026-11-19 00:00:00' + tick;
      return migration + ' | ' + remote + ' | ' + appliedAt;
    })
  ];
  process.stderr.write('MOCK_TARGET_STATES=' + JSON.stringify(versions.filter(version => observedApplied.has(version)).map(version => ({version, observed: observedApplied.has(version), pending: pending.has(version), remote: observedApplied.has(version) || !pending.has(version)}))) + String.fromCharCode(10));
  process.stdout.write(rows.join(String.fromCharCode(10)) + String.fromCharCode(10));
}
`,'utf8');
    const mockSupabase=join(binDir,'supabase');
    writeFileSync(mockSupabase,`#!/bin/sh
exec "$STUDIOFLOW_NODE_BIN" "$STUDIOFLOW_MOCK_SUPABASE_CJS" "$@"
`,'utf8');
    chmodSync(mockSupabase,0o755);
    if(IS_WIN){
      const mockNode=join(binDir,'node');
      writeFileSync(mockNode,`#!/bin/sh
exec "$STUDIOFLOW_NODE_BIN" "$@"
`,'utf8');
      chmodSync(mockNode,0o755);
    }
    writeFileSync(callsFile,'','utf8');

    const validated=runCredValidation({SUPABASE_PROJECT_REF_SECRET:`\t${EXPECTED_REF}\r\n`});
    assert.equal(validated.status,0,validated.detail);
    assert(validated.outputContent.includes('configured=true\n'),
      'a validated production environment must enable the hosted steps');
    const propagatedRef=validated.outputContent.trim().split('\n').find(line=>line.startsWith('project_ref=')).split('=')[1];
    assert.equal(propagatedRef,EXPECTED_REF);

    const extractStepCommand=(stepName)=>{
      const block=getMigrateStep(stepName);
      if(block.includes('        run: >-\n')){
        return block.split('        run: >-\n')[1].trim().split('\n').map(l=>l.trim()).join(' ');
      }
      if(block.includes('        run: |\n')){
        return block.split('        run: |\n')[1].split('\n').map(l=>l.replace(/^          /,'')).join('\n').trim();
      }
      return block.split('        run: ')[1].split('\n')[0].trim();
    };

    const mockBinBashDir=bashRuntime.toBashPath(binDir);
    const nodeBashDir=bashRuntime.toBashPath(dirname(process.execPath));
    const nodeBashBin=bashRuntime.toBashPath(process.execPath);

    for(const stepName of hostedSteps){
      const cmd=extractStepCommand(stepName);
      const wrappedCmd=`export PATH="$STUDIOFLOW_MOCK_BIN_DIR:$STUDIOFLOW_NODE_DIR:$PATH"\n${cmd}`;
      const stepRes=runBash(
        bashRuntime,
        ['-euo','pipefail','-c',wrappedCmd],
        {
          STUDIOFLOW_MOCK_BIN_DIR:mockBinBashDir,
          STUDIOFLOW_NODE_DIR:nodeBashDir,
          STUDIOFLOW_NODE_BIN:nodeBashBin,
          STUDIOFLOW_MOCK_SUPABASE_CJS:mockSupabaseCjs,
          MOCK_SUPABASE_LOG:callsFile,
          SUPABASE_ACCESS_TOKEN:TOKEN_SENTINEL,
          SUPABASE_DB_PASSWORD:PASS_SENTINEL,
          SUPABASE_PROJECT_REF:propagatedRef,
        },
        {
          pathPrefix:[binDir,dirname(process.execPath)],
          wslEnvKeys:[
            'STUDIOFLOW_MOCK_BIN_DIR',
            'STUDIOFLOW_NODE_DIR',
            'STUDIOFLOW_NODE_BIN',
            'STUDIOFLOW_MOCK_SUPABASE_CJS',
            'MOCK_SUPABASE_LOG',
            'SUPABASE_ACCESS_TOKEN',
            'SUPABASE_DB_PASSWORD',
            'SUPABASE_PROJECT_REF',
            'SUPABASE_MIGRATION_LIST_OUTPUT',
          ],
        },
      );
      assert.equal(stepRes.status,0,`${stepName} command failed under mock CLI: ${formatSpawnFailure(stepRes)}`);
    }

    const calls=readFileSync(callsFile,'utf8').trim().split(/\r?\n/).map(line=>JSON.parse(line));
    assert.equal(calls.length,6,'the separate protected payment-function release adds one explicit Supabase CLI command');
    for(const call of calls){
      assert.equal(call.envRef,EXPECTED_REF,'propagated SUPABASE_PROJECT_REF env has zero whitespace');
    }

    assert.deepEqual(calls[0].argv,['migration','list',`--remote=${EXPECTED_REF}`,'--password',PASS_SENTINEL]);
    assert.deepEqual(calls[1].argv.slice(0,2),['db','query']);
    assert.deepEqual(calls[1].argv.slice(3),[`--remote=${EXPECTED_REF}`,'--read-only','--output=csv']);
    assert.deepEqual(calls[2].argv,['db','push','--dry-run',`--remote=${EXPECTED_REF}`,'--password',PASS_SENTINEL]);
    assert.deepEqual(calls[3].argv,['db','push',`--remote=${EXPECTED_REF}`,'--password',PASS_SENTINEL,'--yes']);
    assert.deepEqual(calls[4].argv,[
      'functions','deploy',
      'submit-landing-lead',
      'nexora-whatsapp-connect','nexora-whatsapp-webhook','salon-wa-hub',
      'studioflow-whatsapp-booking','studioflow-booking-invoices',
      'resend-webhook','studioflow-auth-email-hook',
      'nexora-mobile-qr','studioflow-service-ai-images','studioflow-campaign-whatsapp','studioflow-customer-retention',
      'studioflow-welcome-whatsapp','studioflow-tawk-connect',
      'studioflow-map-locations','iron-ink-public','snapshot-accounts','studioflow-subscriptions',
      'staff-attendance',
      `--remote=${EXPECTED_REF}`,'--use-api','--yes',
    ]);
    assert.deepEqual(calls[5].argv,[
      'functions','deploy','studioflow-payments',
      `--remote=${EXPECTED_REF}`,'--use-api','--yes',
    ],'the separate reviewed payment release must target only studioflow-payments');
  } finally {
    rmSync(tempRoot,{recursive:true,force:true});
  }
} else {
  console.log('NOTE: skipped live bash sub-checks on local Windows because no working bash.exe was found (install Git for Windows / Git Bash or set GIT_BASH to run them locally; Linux CI always executes them).');
}

// Exercise the production history parser against remote-only and duplicate timestamp rows.
const localVersions=readdirSync('supabase/migrations')
  .filter(name=>/^\d{14}_.+\.sql$/.test(name))
  .map(name=>name.slice(0,14)).sort();
const history=JSON.parse(readFileSync('docs/integrations/restored-supabase-history.json','utf8'));
const supplementalPending=JSON.parse(readFileSync('docs/integrations/release-pending-migrations.json','utf8'));
const observedHistory=JSON.parse(readFileSync('docs/integrations/observed-production-migration-applications.json','utf8'));
const observedVersions=new Set(observedHistory.migrations.map(record=>record.version));
const pendingVersions=new Set([
  ...(history.release_pending_migrations||[]),
  ...(supplementalPending.migrations||[]),
].map(record=>record.file.split('_',1)[0]).filter(version=>!observedVersions.has(version)));
const pendingOwnerReview=[...new Set([
  ...(supplementalPending.migrations||[]).filter(record=>record.status!=='approved_pending_apply'||record.owner_review!=='approved').map(record=>record.file.split('_',1)[0]),
  ...(history.release_pending_migrations||[])
    .filter(record=>record.status!=='approved_pending_apply'||record.owner_review!=='approved')
    .map(record=>record.file.split('_',1)[0]),
])].filter(version=>pendingVersions.has(version)).sort();
const expectedMigrationOutputs=(count=pendingVersions.size)=>
  `pending_migrations=${count}\n`+
  `pending_owner_review_count=${pendingOwnerReview.length}\n`+
  `pending_owner_review_versions=${pendingOwnerReview.join(',')}\n`;
const baseMigrationList=[
  'LOCAL | REMOTE | TIME (UTC)',
  '------|--------|----------',
  ...localVersions.map(version=>{
    const migration='`'+version+'`';
    const remote=pendingVersions.has(version)?'':migration;
    const appliedAt=pendingVersions.has(version)?'':'`2026-11-19 00:00:00`';
    return migration+' | '+remote+' | '+appliedAt;
  })
].join('\n');
// Production history currently records all three booking migrations as
// applied. Simulate the inverse drift: the remote CLI reports the cross-ledger
// version as pending even though the reviewed ledger records it as applied.
const crossLedger='20261127143200';
const unexpectedlyPendingList=baseMigrationList.replace(
  '`'+crossLedger+'` | `'+crossLedger+'` | `2026-11-19 00:00:00`',
  '`'+crossLedger+'` |  | ',
);
assert.notEqual(unexpectedlyPendingList,baseMigrationList,'the applied cross-ledger version is changed to pending in the fixture');
const unexpectedlyPendingResult=spawnSync(process.execPath,['scripts/verify-supabase-migration-history.mjs'],{
  env:buildCleanEnv({SUPABASE_MIGRATION_LIST_OUTPUT:unexpectedlyPendingList}),encoding:'utf8',windowsHide:true,
});
assert.notEqual(unexpectedlyPendingResult.status,0,'an unexpectedly pending cross-ledger migration requires reconciliation');
assert.match(`${unexpectedlyPendingResult.stdout||''}\n${unexpectedlyPendingResult.stderr||''}`,/20261127143200/);

for(const version of observedVersions){
  const missing=baseMigrationList.replace(
    '`'+version+'` | `'+version+'` | `2026-11-19 00:00:00`',
    '`'+version+'` |  | ',
  );
  assert.notEqual(missing,baseMigrationList,'observed migration must exist in the positive fixture');
  const rejected=spawnSync(process.execPath,['scripts/verify-supabase-migration-history.mjs'],{
    env:buildCleanEnv({SUPABASE_MIGRATION_LIST_OUTPUT:missing}),encoding:'utf8',windowsHide:true,
  });
  assert.notEqual(rejected.status,0,'observed migration missing from remote must fail closed: '+version);
  assert.match(rejected.stderr||'',new RegExp(version));
}

const historyOutputDirectory=mkdtempSync(join(tmpdir(),'studioflow-migration-history-'));
try{
  const outputPath=join(historyOutputDirectory,'output');
  const runHistory=(migrationList)=>spawnSync(process.execPath,['scripts/verify-supabase-migration-history.mjs'],{
    env:buildCleanEnv({SUPABASE_MIGRATION_LIST_OUTPUT:migrationList,GITHUB_OUTPUT:outputPath}),
    encoding:'utf8',windowsHide:true,
  });
  const checked=runHistory(baseMigrationList);
  assert.equal(checked.status,0,checked.stderr);
  assert.equal(readFileSync(outputPath,'utf8'),expectedMigrationOutputs());
  writeFileSync(outputPath,'');
  // The reconciled production ledger has no pending migrations. A fully
  // matched local/remote history must emit a zero-pending deploy gate output.
  const fullyRecordedList=baseMigrationList;
  const fullyRecorded=runHistory(fullyRecordedList);
  assert.equal(fullyRecorded.status,0,fullyRecorded.stderr);
  assert.equal(readFileSync(outputPath,'utf8'),expectedMigrationOutputs());
} finally {
  rmSync(historyOutputDirectory,{recursive:true,force:true});
}

const remoteOnlyResult=spawnSync(process.execPath,['scripts/verify-supabase-migration-history.mjs'],{
  env:buildCleanEnv({
    SUPABASE_MIGRATION_LIST_OUTPUT:baseMigrationList+'\n              | `20990101000000` | `2099-01-01 00:00:00`',
  }),
  encoding:'utf8',
  windowsHide:true,
});
assert.notEqual(remoteOnlyResult.status,0,'remote-only applied migration must fail closed');
const remoteOnlyOutput=`${remoteOnlyResult.stdout||''}\n${remoteOnlyResult.stderr||''}`;
assert(remoteOnlyOutput.includes('20990101000000'),
  'remote-only failure must identify the unmatched remote version: '+remoteOnlyOutput);

const duplicateRemoteResult=spawnSync(process.execPath,['scripts/verify-supabase-migration-history.mjs'],{
  env:buildCleanEnv({
    SUPABASE_MIGRATION_LIST_OUTPUT:baseMigrationList+'\n              | `20261118203000` | `2026-11-18 20:30:00`',
  }),
  encoding:'utf8',
  windowsHide:true,
});
assert.notEqual(duplicateRemoteResult.status,0,'duplicate remote migration history row must fail closed');
const duplicateRemoteOutput=`${duplicateRemoteResult.stdout||''}\n${duplicateRemoteResult.stderr||''}`;
assert(duplicateRemoteOutput.includes('duplicate remote migration history rows'),
  'duplicate remote failure must explain the duplicate history row: '+duplicateRemoteOutput);

// Regression: subscription and trial migrations appeared in the pending ledger
// after Supabase had already applied them. Preserve any genuinely pending
// migrations until explicitly approved. Reproduce the stale release ledger without dropping
// any legitimate pending entries, and verify reconciliation preserves
// their pending count instead of falsely reporting a zero-pending release.
// Use the newest applied release group so the stale-ledger fixture reaches
// the remote mismatch guard instead of the earlier timestamp-order guard.
// Derive that group from the ledger instead of hardcoding versions: the stale
// fixture drops the group out of the applied history, so it only reaches the
// remote mismatch guard while every dropped version still sorts after the
// newest remaining applied one. A fixed group stops satisfying that as soon as
// a later release is applied, which would make this contract fail on every
// subsequent production release rather than on a real regression.
const appliedVersionsNewestFirst=[...new Set([
  ...history.applied_versions,
  ...history.post_export_applied_versions.map(record=>record.version),
  ...observedVersions,
])].sort();
const reconciledReleaseVersions=appliedVersionsNewestFirst.slice(-10);
assert(reconciledReleaseVersions.length>0,
  'the stale-ledger fixture needs at least one applied release migration');
const newestRemainingApplied=appliedVersionsNewestFirst
  .filter(version=>!reconciledReleaseVersions.includes(version)).at(-1)||'';
assert(reconciledReleaseVersions.every(version=>version>newestRemainingApplied),
  'the stale-ledger fixture group must sort after the remaining applied history');
const historyFixtureDirectory=mkdtempSync(join(tmpdir(),'studioflow-release-history-'));
try{
  mkdirSync(join(historyFixtureDirectory,'scripts'),{recursive:true});
  mkdirSync(join(historyFixtureDirectory,'docs','integrations'),{recursive:true});
  mkdirSync(join(historyFixtureDirectory,'supabase','migrations'),{recursive:true});
  writeFileSync(
    join(historyFixtureDirectory,'scripts','verify-supabase-migration-history.mjs'),
    readFileSync('scripts/verify-supabase-migration-history.mjs','utf8'),
  );
  for(const name of readdirSync('supabase/migrations')){
    if(/^\d{14}_.+\.sql$/.test(name)){
      writeFileSync(join(historyFixtureDirectory,'supabase','migrations',name),readFileSync(join('supabase','migrations',name)));
    }
  }
  // The history verifier validates the original SQL of retimestamped pending
  // migrations against archived checksums. Keep that evidence in the isolated
  // fixture, outside the executable migration directory, just as in the repo.
  cpSync('supabase/reconciled-migrations',
    join(historyFixtureDirectory,'supabase','reconciled-migrations'),{recursive:true});
  const liveHistory=JSON.parse(readFileSync('docs/integrations/restored-supabase-history.json','utf8'));
  const reconciledReleaseRecords=reconciledReleaseVersions.map(version=>{
    const record=liveHistory.post_export_applied_versions.find(entry=>entry.version===version)||observedHistory.migrations.find(entry=>entry.version===version);
    assert(record,'release migration must be recorded as applied: '+version);
    return record;
  });
  const staleHistory={
    ...liveHistory,
    post_export_applied_versions:liveHistory.post_export_applied_versions
      .filter(record=>!reconciledReleaseVersions.includes(record.version)),
  };
  const stalePending={
    ...supplementalPending,
    status:'pending_owner_review',
    migrations:[
      ...(supplementalPending.migrations||[]),
      ...reconciledReleaseRecords.filter(record=>!(supplementalPending.migrations||[]).some(entry=>entry.file===record.file)).map(record=>({
        version:record.version,
        file:record.file,
        name:record.name,
        sha256:record.sha256||'',
        purpose:record.purpose,
      })),
    ],
  };
  writeFileSync(
    join(historyFixtureDirectory,'docs','integrations','restored-supabase-history.json'),
    JSON.stringify(staleHistory),
  );
  writeFileSync(
    join(historyFixtureDirectory,'docs','integrations','release-pending-migrations.json'),
    JSON.stringify(stalePending),
  );
  const observationPath=join(historyFixtureDirectory,'docs','integrations','observed-production-migration-applications.json');
  writeFileSync(observationPath,JSON.stringify({
    ...observedHistory,
    migrations:observedHistory.migrations.filter(record=>!reconciledReleaseVersions.includes(record.version)),
  }));
  const staleResult=spawnSync(process.execPath,['scripts/verify-supabase-migration-history.mjs'],{
    cwd:historyFixtureDirectory,
    env:buildCleanEnv({SUPABASE_MIGRATION_LIST_OUTPUT:baseMigrationList,NODE_OPTIONS:''}),
    encoding:'utf8',
    windowsHide:true,
  });
  assert.notEqual(staleResult.status,0,
    'a release that lists remotely-applied migrations as pending must fail closed');
  const staleOutput=`${staleResult.stdout||''}\n${staleResult.stderr||''}`;
  const legitimatePendingVersions=[
    ...(liveHistory.release_pending_migrations||[]),
    ...(supplementalPending.migrations||[]),
  ].map(record=>record.file.split('_',1)[0]).filter(version=>!observedVersions.has(version)).sort();
  assert(staleOutput.includes('Local-only (pending) versions: '+(legitimatePendingVersions.join(', ')||'(none)')),
    'the failure must preserve the legitimate Phase 02 pending set while identifying stale payment entries: '+staleOutput);
  for(const version of reconciledReleaseVersions){
    assert(staleOutput.includes(version),
      'the failure must name the stale pending release migration '+version+': '+staleOutput);
  }
  // Reconciliation: record the verified live release versions as
  // applied again while retaining any unrelated Phase 02 pending entries.
  writeFileSync(
    join(historyFixtureDirectory,'docs','integrations','restored-supabase-history.json'),
    JSON.stringify(liveHistory),
  );
  writeFileSync(
    join(historyFixtureDirectory,'docs','integrations','release-pending-migrations.json'),
    JSON.stringify(supplementalPending),
  );
  writeFileSync(observationPath,JSON.stringify(observedHistory));
  const reconciledResult=spawnSync(process.execPath,['scripts/verify-supabase-migration-history.mjs'],{
    cwd:historyFixtureDirectory,
    env:buildCleanEnv({SUPABASE_MIGRATION_LIST_OUTPUT:baseMigrationList,GITHUB_OUTPUT:join(historyFixtureDirectory,'output'),NODE_OPTIONS:''}),
    encoding:'utf8',
    windowsHide:true,
  });
  assert.equal(reconciledResult.status,0,
    'recording verified remote history must restore the release gate: '+(reconciledResult.stderr||''));
  assert.equal(
    readFileSync(join(historyFixtureDirectory,'output'),'utf8'),
    expectedMigrationOutputs(legitimatePendingVersions.length),
    'reconciliation must remove stale payment entries while preserving every reviewed pending migration',
  );
  // A newly applied pending candidate must be explicitly reviewed and hash
  // verified. Simulate approval only in this disposable fixture.
  const candidate=supplementalPending.migrations.find(item=>item.status==='pending_owner_review'&&item.sha256);
  if(candidate){
    const pendingPath=join(historyFixtureDirectory,'docs','integrations','release-pending-migrations.json');
    const outputPath=join(historyFixtureDirectory,'output');
    const appliedList=baseMigrationList.replace('`'+candidate.version+'` |  | ','`'+candidate.version+'` | `'+candidate.version+'` | ');
    assert.notEqual(appliedList,baseMigrationList);
    const runCandidate=(list)=>{writeFileSync(outputPath,'');return spawnSync(process.execPath,['scripts/verify-supabase-migration-history.mjs'],{
      cwd:historyFixtureDirectory,env:buildCleanEnv({SUPABASE_MIGRATION_LIST_OUTPUT:list,GITHUB_OUTPUT:outputPath,NODE_OPTIONS:''}),encoding:'utf8',windowsHide:true,
    });};
    assert.notEqual(runCandidate(appliedList).status,0,'unreviewed remote application must fail closed');
    const reviewed={...supplementalPending,migrations:supplementalPending.migrations.map(record=>record.version===candidate.version?
      {...record,status:'approved_pending_apply',owner_review:'approved',approved_at:'2026-12-26'}:record)};
    writeFileSync(pendingPath,JSON.stringify(reviewed));
    let checked=runCandidate(baseMigrationList);
    assert.equal(checked.status,0,checked.stderr);
    assert.match(readFileSync(outputPath,'utf8'),new RegExp('pending_owner_review_count='+String(pendingOwnerReview.length-1)+'\\n'));
    checked=runCandidate(appliedList);assert.equal(checked.status,0,checked.stderr);
    assert.match(readFileSync(outputPath,'utf8'),new RegExp('pending_migrations='+String(pendingVersions.size-1)+'\\n'));
    assert.match(checked.stdout,/explicitly reviewed, remotely applied migration/);
    reviewed.migrations.find(record=>record.version===candidate.version).sha256='0'.repeat(64);
    writeFileSync(pendingPath,JSON.stringify(reviewed));
    assert.notEqual(runCandidate(appliedList).status,0,'changed approved source must fail closed');
  }
} finally {
  rmSync(historyFixtureDirectory,{recursive:true,force:true});
}

console.log('PASS: only apply_and_deploy can apply migrations or deploy functions; both deploy_only and automatic website releases require a successful read-only migration check with zero reviewed pending migrations.');

// --- Edge Function deployment contract -----------------------------------
// Every function the Production workflow deploys must have an explicit
// config.toml entry. Without one the Supabase CLI falls back to the gateway
// default (verify_jwt = true), which silently changes the function's auth
// contract -- exactly how studioflow-booking-emails would have shipped with a
// gateway JWT check that breaks its CORS preflight and GET status probe.
const supabaseConfig = readFileSync('supabase/config.toml', 'utf8').replace(/\r\n?/g, '\n');
const deployStepBlock = getMigrateStep('Deploy reviewed Edge Functions (manual apply_and_deploy only)');
const deployRun = deployStepBlock.split('        run: >-\n')[1];
assert(deployRun, 'Edge Function deploy step must use a folded run block');
const deployedFunctions = deployRun
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => /^[a-z0-9-]+(\s+[a-z0-9-]+)*$/.test(line) && !line.startsWith('supabase'))
  .flatMap((line) => line.split(/\s+/));
const trackedFunctions = readdirSync('supabase/functions', { withFileTypes: true })
  .filter(entry => entry.isDirectory() && existsSync(join('supabase/functions', entry.name, 'index.ts')))
  .map(entry => entry.name);
const retainedPhase08Functions=new Set([
  'studioflow-booking-emails','studioflow-email-retry','studioflow-payments',
]);
const externallyGatedFunctions=new Set([
  'studioflow-booking-whatsapp-reminder',
  'nexora-registration-otp',
]);
const excludedFromGenericDeploy=new Set([...retainedPhase08Functions,...externallyGatedFunctions]);
assert.deepEqual([...deployedFunctions].sort(),
  trackedFunctions.filter(name=>!excludedFromGenericDeploy.has(name)).sort(),
  'Generic production deploy must deploy reviewed tracked functions while preserving explicit exclusions');
for(const name of retainedPhase08Functions){
  assert(!deployedFunctions.includes(name),`${name} is already deployed and must not be redeployed by a generic release`);
}
for(const name of externallyGatedFunctions){
  assert(!deployedFunctions.includes(name),`${name} must stay out of generic deploy until its external prerequisites are verified`);
}
for (const name of deployedFunctions) {
  const block = supabaseConfig.split(`[functions.${name}]`)[1]?.split(/^\s*\[/m)[0];
  assert.match(block ?? '', /^\s*verify_jwt\s*=\s*(?:true|false)\s*$/m,
    `[functions.${name}] must state verify_jwt explicitly in its own config block`);
}
// The container's last entry must not bleed into the next function.
assert(!/[^#]\n\[functions\./.test(supabaseConfig.slice(0, supabaseConfig.indexOf('[functions.') + 1)),
  'config.toml must start function blocks at column 0');

// These routes authenticate in their handlers or provide public, scoped access.
for (const name of ['salon-wa-hub', 'nexora-whatsapp-webhook', 'studioflow-whatsapp-booking', 'submit-landing-lead', 'studioflow-map-locations', 'studioflow-customer-retention', 'iron-ink-public', 'snapshot-accounts']) {
  const block = supabaseConfig.split(`[functions.${name}]`)[1].split('[')[0];
  assert(block.includes('verify_jwt = false'), `${name} must keep verify_jwt = false (the handler owns the access check)`);
}
// The owner connect endpoint must keep gateway JWT verification.
assert(supabaseConfig.split('[functions.nexora-whatsapp-connect]')[1].split('[')[0].includes('verify_jwt = true'),
  'nexora-whatsapp-connect must keep verify_jwt = true');
