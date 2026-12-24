"""Server-only one-shot worker. Schedule externally. Importing never reads a mailbox."""
import argparse
import base64
import hashlib
import json
import os
import re
import sys
import time
import unicodedata
from datetime import date, datetime, timedelta, timezone
from email import policy
from email.parser import BytesParser
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import UUID

JST = timezone(timedelta(hours=9))
GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me'
SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
TERMS = '{解約 キャンセル 自動更新 退会 購読停止 更新停止 cancelled canceled cancellation "will not renew" "turned off"}'
FINAL = re.compile(
    r'(?:解約|キャンセル|退会)(?:のお?手続き|手続き)?(?:が|は|を)?(?:正常に)?完了(?:し|いたし|致し)ました'
    r'|(?:サブスクリプション|定期購入|有料会員|契約|プラン)(?:を|は|が)(?:解約|キャンセル)(?:され|し)ました'
    r'|自動更新(?:が|を|は)(?:オフに|停止)(?:され|し|なり)ました'
    r'|\b(?:subscription|membership|plan) (?:has been|is|was) cancel(?:l)?ed\b'
    r'|\b(?:your subscription will not renew|auto[- ]?renewal (?:has been|is) turned off)\b', re.I)
UNSAFE = re.compile(
    r'完了しました(?:ら|か|と表示)|解約しました(?:ら|か)|解約完了の例|未完了|失敗|できません|できませんでした|解約方法|解約の方法|解約申請|申請を受|受付|予約|手続き中|取消|取り消|撤回|再開|再登録|ご注文|注文の|配送|返金|した場合|よくある質問|解約予定|完了していません'
    r'|how to|order\b|request(?:ed)?\b|pending|failed|reactivated|resumed|not cancel|if .{0,80}cancel|confirm your|action required|refund|\?', re.I)
END = re.compile(r'(?:ご?利用期限(?!日[ま後])日?|ご?利用終了日|契約が終了する|契約終了日|有効期限|access until|expires on|ends on)\s*(?:は|:)?\s*', re.I)


def normalized(s):
    return ' '.join(unicodedata.normalize('NFKC', str(s)).split()).casefold()


class VisibleText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.skip = 0
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag in ('style', 'script', 'blockquote', 'head'):
            self.skip += 1
        elif tag in ('p','br','div','li','tr'):
            self.parts.append('\n')

    def handle_endtag(self, tag):
        if tag in ('style', 'script', 'blockquote', 'head'):
            self.skip = max(0, self.skip - 1)

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def text_body(msg):
    if any(p.get_content_type() == 'message/rfc822' for p in msg.walk()):
        return ''
    part = msg.get_body(preferencelist=('plain','html'))
    if not part or part.get_filename() or part.is_attachment():
        return ''
    try:
        text = part.get_content()
    except (LookupError, ValueError):
        return ''
    if part.get_content_type() == 'text/html':
        parser = VisibleText()
        parser.feed(text)
        text = ''.join(parser.parts)
    text = re.split(r'(?im)^\s*(?:>|On .+ wrote:|[- ]*(?:forwarded message|original message|転送メッセージ)|From:)', text)[0]
    return normalized(text)


def authenticated(msg, sender, parent=None):
    headers = msg.get_all('Authentication-Results', [])
    if not headers:
        return False
    # Only trust the top Gmail result. Ignore an upstream relay only with an exact signature.
    auth = normalized(headers[0])
    if not auth.startswith('mx.google.com;') or any(
            normalized(h).startswith('mx.google.com;') for h in headers[1:]):
        return False
    domain = sender.split('@')[1]
    if parent and not domain.endswith('.' + parent):
        return False
    aligned = re.search(r';\s*dmarc=pass\b[^;]*\bheader\.from='
                        + re.escape(parent or domain) + r'(?=\s|;|$)',auth)
    signed = re.search(r';\s*dkim=pass\b[^;]*\bheader\.i=[^@;\s]*@'
                       + re.escape(domain) + r'(?=\s|;|$)',auth)
    return bool(aligned and (signed or (not parent and len(headers) == 1)))


def completed(subject, body):
    match = FINAL.search(body)
    if not match or UNSAFE.search(subject):
        return False
    if not UNSAFE.search(body):
        return True
    # Only a definitive subject and a matching statement near the beginning
    # may override help text in the footer. Keep contradictions pending.
    if not re.search(r'(?:解約|退会)(?:処理|手続き)?完了|メンバーシップのキャンセル|membership has been cancel(?:l)?ed',subject):
        return False
    if match.start() > 450 or UNSAFE.search(body[:match.end()]):
        return False
    return not re.search(r'未完了|キャンセルでき|解約でき|申請中|解約受付|申請受付|解約予定|処理に失敗|完了しました(?:ら|か|と表示)|(?:再開|再登録|撤回|取消|取り消し)(?:を|が)?(?:し|され)ました|reactivated|resumed|not cancel|pending|failed|refund',body)


def classify(item, rules, now):
    if set(item.get('labelIds', [])) & {'TRASH','SPAM','DRAFT','SENT'}:
        return None
    t = int(item['internalDate']) / 1000
    if t > now or t <= 0:
        return None
    msg = BytesParser(policy=policy.default).parsebytes(base64.urlsafe_b64decode(item['raw'] + '==='))
    if len(msg.get_all('From', [])) != 1 or len(msg.get_all('Subject', [])) != 1:
        return None
    origin = msg['From']
    if origin.defects or len(origin.addresses) != 1:
        return None
    sender = origin.addresses[0].addr_spec.lower()
    subject = normalized(msg['Subject'])
    if re.match(r'^(?:fwd?|re|転送|返信)\s*:', subject):
        return None
    body = text_body(msg)
    content = subject + ' ' + body
    if not re.search('解約|キャンセル|自動更新|退会|購読停止|更新停止|cancel|will not renew|turned off', content):
        return None
    matches = [r for r in rules if sender == r['sender'].lower() and normalized(r['product']) in content]
    if not matches or not all(authenticated(msg,sender,r.get('dmarcDomain')) for r in matches):
        return None
    observed = datetime.fromtimestamp(t, JST).date().isoformat()
    result = {'observedOn':observed, 'status':'review'}
    if len(matches) != 1:
        return {**result, 'key':'unmatched'}
    rule, = matches
    result['key'] = rule['key']
    if rule.get('plan'):
        result['plan'] = rule['plan']
        if normalized(rule['plan']) not in content:
            return result
    # Require explicit completion in the current body and a subscription context.
    if (not completed(subject,body) or '\ufffd' in content
        or not re.search('定期購入|サブスク|契約|会員|メンバーシップ|プラン|自動更新|購読|月額|年額|subscription|membership|plan|auto[- ]?renewal',content)
        or not re.search('解約|キャンセル|退会|自動更新|購読停止|更新停止|cancel|will not renew|turned off',subject)
        or normalized(rule['product']) not in body):
        return result
    ends = set()
    for marker in END.finditer(content):
        m = re.match(r'(\d{4})[-/年]\s*(\d{1,2})[-/月]\s*(\d{1,2})(?:日)?(?!\d)', content[marker.end():])
        if not m:
            return result
        try:
            ends.add(date(*map(int, m.groups())).isoformat())
        except ValueError:
            return result
    if len(ends) > 1:
        return result
    if ends:
        result['endDate'] = ends.pop()
    result['status'] = 'canceled'
    return result


def scan(get, mailbox, rules, since, now):
    if get('/profile', {})['emailAddress'].casefold() != mailbox.casefold():
        raise ValueError('account mismatch')
    params = {'q': 'after:' + str(int(since)) + ' {' + ' '.join(
        'from:' + s for s in sorted(set(r['sender'] for r in rules))) + '} ' + TERMS,
        'maxResults':100, 'includeSpamTrash':'false'}
    events, seen, pages = {}, set(), set()
    while True:
        page = get('/messages', params.copy())
        for row in page.get('messages', []):
            mid = row['id']
            if mid in seen:
                continue
            if not re.fullmatch('[a-zA-Z0-9_-]+', mid):
                raise ValueError('bad id')
            seen.add(mid)
            item = get('/messages/' + mid, {'format':'raw'})
            if item['id'] != mid:
                raise ValueError('wrong response')
            event = classify(item, rules, now)
            if event:
                digest = hashlib.sha256((mailbox.lower() + ':' + mid).encode()).hexdigest()
                events[digest] = event
        token = page.get('nextPageToken')
        if not token:
            return events
        if token in pages:
            raise ValueError('pagination loop')
        pages.add(token)
        params['pageToken'] = token


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def request(url, headers, data=None):
    req = Request(url, data=data, headers=headers)
    with build_opener(NoRedirect()).open(req, timeout=30) as response:
        return json.load(response)


def get_gmail():
    token = request('https://oauth2.googleapis.com/token',
                    {'Content-Type':'application/x-www-form-urlencoded'},
                    urlencode({'client_id':os.environ['GMAIL_CLIENT_ID'],
                               'client_secret':os.environ['GMAIL_CLIENT_SECRET'],
                               'refresh_token':os.environ['GMAIL_REFRESH_TOKEN'],
                               'grant_type':'refresh_token'}).encode())
    if token.get('scope','').split() != [SCOPE]:
        raise ValueError('dedicated read-only grant required')
    return lambda path, params: request(GMAIL + path + '?' + urlencode(params),
                                        {'Authorization':'Bearer ' + token['access_token']})


def publish(uid, events):
    base = os.environ['SUPABASE_URL'].rstrip('/')
    if not re.fullmatch(r'https://[a-z0-9-]+\.supabase\.co', base):
        raise ValueError('unexpected destination')
    key = os.environ['SUPABASE_SERVICE_ROLE_KEY']
    result = request(base + '/rest/v1/rpc/merge_subscription_mail',
                     {'Authorization':'Bearer ' + key, 'apikey':key, 'Content-Type':'application/json'},
                     json.dumps({'owner_id':uid,'events':events}).encode())
    if result is not True:
        raise ValueError('feed not found')


def run(config, checkpoint, get, send, now):
    uid = str(UUID(config['user_id']))
    mailbox, rules = config['mailbox'], config['rules']
    if not rules or not mailbox:
        raise ValueError('missing binding')
    for r in rules:
        if (not re.fullmatch(r'[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+',r['sender'])
                or not isinstance(r['product'],str) or not normalized(r['product']) or not re.fullmatch(r'[^|]+\|(Apple|Google|PayPal|直接)',r['key'])):
            raise ValueError('bad rule')
    fingerprint = hashlib.sha256(json.dumps(config, sort_keys=True).encode()).hexdigest()
    previous = json.loads(checkpoint.read_text()) if checkpoint.exists() else {}
    start = previous.get('at') if previous.get('binding') == fingerprint else None
    since = start - 7 * 86400 if start and start <= now else now - 731 * 86400
    events = scan(get, mailbox, rules, since, now)
    if events:
        send(uid,events)
    tmp = checkpoint.with_suffix('.tmp-' + str(os.getpid()))
    tmp.write_text(json.dumps({'binding':fingerprint,'at':now}))
    tmp.replace(checkpoint)
    return len(events)


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('--sync',action='store_true',required=True)
    cli.add_argument('config',type=Path)
    cli.add_argument('checkpoint',type=Path)
    args = cli.parse_args()
    if os.environ.get('ENABLE_SUBSCRIPTION_MAIL') != '1':
        sys.exit('sync disabled')
    try:
        cfg = json.loads(args.config.read_text())
        print('processed',run(cfg,args.checkpoint,get_gmail(),publish,int(time.time())))
    except Exception as exc:
        sys.exit('sync failed (' + type(exc).__name__ + ')')
