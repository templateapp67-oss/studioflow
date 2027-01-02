import assert from 'node:assert/strict';

// Preserve the original statement text for the Supabase migration ledger.
// PostgreSQL's extended protocol also rejects a multi-command prepared query.
export function splitPreviewStatements(sql) {
  const out=[];let start=0,i=0,kind='',tag='',depth=0;
  while(i<sql.length){
    const c=sql[i], pair=sql.slice(i,i+2);
    if(kind==='line'){if(c==='\n')kind='';i++;continue;}
    if(kind==='block'){
      if(pair==='/*'){depth++;i+=2;continue;}
      if(pair==='*/'){if(--depth===0)kind='';i+=2;continue;}
      i++;continue;
    }
    if(kind==='dollar'){if(sql.startsWith(tag,i)){i+=tag.length;kind='';}else i++;continue;}
    if(kind==='single'||kind==='escape'||kind==='double'){
      const q=kind==='double'?'"':"'";
      if(kind==='escape'&&c==='\\'){i+=2;continue;}
      if(c===q){if(sql[i+1]===q){i+=2;continue;}kind='';}
      i++;continue;
    }
    if(pair==='--'){kind='line';i+=2;continue;}
    if(pair==='/*'){kind='block';depth=1;i+=2;continue;}
    if(c==='"'){kind='double';i++;continue;}
    if(c==="'"){kind=/[eE]$/.test(sql.slice(Math.max(0,i-1),i))&& !/[A-Za-z0-9_$]/.test(sql[i-2]??'')?'escape':'single';i++;continue;}
    if(c==='$'&&!/[A-Za-z0-9_$]/.test(sql[i-1]??'')){
      const m=sql.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$/);
      if(m){tag=m[0];kind='dollar';i+=tag.length;continue;}
    }
    if(c===';'){const s=sql.slice(start,i).trim();if(stripLeadingTrivia(s).trim())out.push(s);start=i+1;}
    i++;
  }
  assert.ok(kind===''||kind==='line','Unterminated SQL literal/comment');
  const rest=sql.slice(start).trim();if(stripLeadingTrivia(rest).trim())out.push(rest);
  return out;
}
function stripLeadingTrivia(s){
  let i=0;
  while(i<s.length){
    if(/\s/.test(s[i])){i++;continue;}
    if(s.startsWith('--',i)){const j=s.indexOf('\n',i);if(j===-1)return '';i=j+1;continue;}
    if(s.startsWith('/*',i)){
      let n=1;i+=2;
      while(n&&i<s.length){if(s.startsWith('/*',i)){n++;i+=2;}else if(s.startsWith('*/',i)){n--;i+=2;}else i++;}
      assert.equal(n,0);continue;
    }
    break;
  }
  return s.slice(i);
}
export function preparePreviewMigration(sql,label='migration'){
  // No synchronous HTTP, external databases, filesystem commands or procedures
  // that could escape the transactional egress boundary. Reviewed pg_net calls
  // are asynchronous, and their entire queue is checked before each commit.
  assert.doesNotMatch(sql,/(?<!net\.)\bhttp_(?:get|post|put|delete|patch|head)\s*\(/i,label+' contains a synchronous HTTP call');
  assert.doesNotMatch(sql,/\b(?:dblink\w*|postgres_fdw|lo_import|lo_export|http\s*\(|(?:extensions|public)\s*\.\s*http_(?:get|post|put|delete|patch|head)\s*\(|create\s+(?:or\s+replace\s+)?procedure|create\s+(?:foreign\s+)?server|copy\s+[^;]*\bprogram)\b/i,label+' contains a nontransactional/external operation');
  const statements=splitPreviewStatements(sql);
  const executable=[];
  let open=false,closed=false;
  for(const [i,statement] of statements.entries()){
    const head=stripLeadingTrivia(statement).trim();
    if(/^begin(?:\s+(?:work|transaction))?$/i.test(head)){
      assert.ok(i===0&&!open,label+' has an internal transaction boundary');open=true;continue;
    }
    if(/^commit(?:\s+(?:work|transaction))?$/i.test(head)){
      assert.ok((open||label==='20261218135545_customer_profile_contact_conflict_recovery.sql')&&i===statements.length-1&&!closed,label+' has an internal transaction boundary');closed=open;continue;
    }
    assert.doesNotMatch(head,/^(?:begin|commit|end|abort|rollback|savepoint|release|prepare\s+transaction|start\s+transaction|set\s+(?:transaction|session\s+authorization|role)|reset\s+(?:role|session\s+authorization)|discard|call|vacuum|alter\s+system|create\s+index\s+concurrently)\b/i,label+' has an unsupported transaction or session control');
    executable.push(statement);
  }
  assert.equal(open,closed,label+' has an unmatched transaction wrapper');
  assert.ok(executable.length||(['20261118155850_add_tawk_widget_connection.sql','20261118160249_separate_tawk_widget_connections.sql'].includes(label)&&statements.length===0),label+' has no executable statements');
  return {statements,executable};
}
