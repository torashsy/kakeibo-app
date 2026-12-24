import base64
import json
import tempfile
import unittest
from datetime import datetime
from email.message import EmailMessage
from pathlib import Path
from unittest.mock import patch

import cancellation_mail as m

cfg = json.loads(Path(__file__).with_name('mail.example.json').read_text())
now = int(datetime.fromisoformat('2026-12-24T02:00:00+09:00').timestamp())
body = '動画プランの解約手続きが完了しました。利用期限: 2026年12月7日'
subject = '動画プランの解約完了'
auth = 'mx.google.com; dmarc=pass (p=reject) header.from=example.invalid'


def message(text=body, title=subject, sender='billing@example.invalid', mid='a123', html=False,
            result=auth, attachment=False):
    msg = EmailMessage()
    msg['From'] = '請求元 <' + sender + '>'
    msg['Subject'] = title
    msg['Authentication-Results'] = result
    msg.set_content(text,subtype='html' if html else 'plain',cte='base64')
    if attachment:
        msg.add_attachment(body,filename='terms.txt')
    raw = base64.urlsafe_b64encode(msg.as_bytes()).decode().rstrip('=')
    return {'id':mid,'raw':raw,'labelIds':['INBOX'],'internalDate':str(
        int(datetime.fromisoformat('2026-12-01T15:01:00+00:00').timestamp()*1000))}


def inbox(path,params):
    if path == '/profile':
        return {'emailAddress':cfg['mailbox']}
    if path == '/messages':
        page = {'messages':[{'id':'a123'}]}
        return page if 'pageToken' in params else dict(page,nextPageToken='next')
    assert path == '/messages/a123' and params == {'format':'raw'}
    return message()


def parse(*args, **kwargs):
    return m.classify(message(*args, **kwargs),cfg['rules'],now)


def scan():
    return m.scan(inbox,cfg['mailbox'],cfg['rules'],now-86400*731,now)


class TestMail(unittest.TestCase):
    def test_redaction_pagination_and_timezone(self):
        result = scan()
        self.assertEqual(len(result),1)
        self.assertRegex(next(iter(result)),r'^[a-f0-9]{64}$')
        self.assertEqual(list(result.values()),[{'observedOn':'2026-12-02','status':'canceled',
                                                'key':'動画プラン|直接','endDate':'2026-12-07'}])

    def test_english_html(self):
        e = parse('<body>動画プラン Your subscription has been cancelled.</body>',
                  'Subscription canceled',html=True)
        self.assertEqual(e['status'],'canceled')
        self.assertNotIn('endDate',e)

    def test_store_specific(self):
        e = parse('iCloud+ 200GB の自動更新を停止しました','自動更新の停止','platform@example.invalid')
        self.assertEqual(e['key'],'icloud+|Apple')
        self.assertEqual(e['status'],'canceled')
        self.assertEqual(parse('iCloud+ の自動更新を停止しました','自動更新の停止',
                               'platform@example.invalid')['status'],'review')

    def test_negative_templates(self):
        for text in ['解約を申請しました','解約は未完了です','解約を受け付けました',
                     '解約できませんでした','解約完了予定','注文のキャンセルが完了しました',
                     '解約方法\n'+body,'再開しました。'+body,'If your subscription has been canceled',
                     '確認\n> '+body,'契約\n-----Original Message-----\n'+body,
                     '解約が完了しました。利用期限:2026/02/30',body+' 利用期限:2027-01-01']:
            with self.subTest(text=text):
                self.assertEqual(parse(text)['status'],'review')
        self.assertEqual(parse('案内',attachment=True)['status'],'review')
        self.assertEqual(parse('<blockquote>'+body+'</blockquote>',html=True)['status'],'review')
        self.assertEqual(parse(body,'ご利用ガイド')['status'],'review')

    def test_authentication_and_scope(self):
        for result in [auth.replace('pass','fail'),auth+'.evil',auth.replace('mx.google.com','mx.invalid')]:
            self.assertIsNone(parse(result=result))
        self.assertIsNone(parse(sender='billing@example.invalid.evil'))
        self.assertIsNone(parse(title='Fwd: '+subject))
        for label in ['SPAM','DRAFT','TRASH','SENT']:
            self.assertIsNone(m.classify(dict(message(),labelIds=[label]),cfg['rules'],now))
        with patch.dict(m.os.environ,{'GMAIL_CLIENT_ID':'x','GMAIL_CLIENT_SECRET':'x','GMAIL_REFRESH_TOKEN':'x'}):
            with patch.object(m,'request',return_value={'scope':m.SCOPE+' other'}):
                with self.assertRaises(ValueError):
                    m.get_gmail()

    def test_ambiguous_match(self):
        rules = [cfg['rules'][0],dict(cfg['rules'][0],key='動画プラン|Google')]
        self.assertEqual(m.classify(message(),rules,now)['status'],'review')

    def test_no_publication_on_failure(self):
        with tempfile.TemporaryDirectory() as tmp:
            cp = Path(tmp)/'cp.json'
            events = []
            with self.assertRaises(ValueError):
                m.run(dict(cfg,mailbox='different@example.invalid'),cp,inbox,lambda *a: events.append(a),now)
            def broken(path,params):
                if 'pageToken' in params:
                    raise TimeoutError()
                return inbox(path,params)
            with self.assertRaises(TimeoutError):
                m.run(cfg,cp,broken,lambda *a:events.append(a),now)
            self.assertEqual(events,[])
            self.assertFalse(cp.exists())

    def test_checkpoint_after_success_and_retry(self):
        with tempfile.TemporaryDirectory() as tmp:
            cp = Path(tmp)/'cp.json'
            events,queries = [],[]
            def read(path,params):
                if path == '/messages':
                    queries.append(params['q'])
                return inbox(path,params)
            def fail(*_):
                raise RuntimeError()
            with self.assertRaises(RuntimeError):
                m.run(cfg,cp,read,fail,now)
            self.assertFalse(cp.exists())
            for t in [now,now+60]:
                self.assertEqual(m.run(cfg,cp,read,lambda *args:events.append(args),t),1)
            self.assertEqual(events[0],events[1])
            self.assertEqual(events[0][0],cfg['user_id'])
            self.assertIn('after:'+str(now-7*86400),queries[-1])
            self.assertNotIn('mailbox',cp.read_text())

    def test_transport_methods_and_minimal_payload(self):
        with patch.dict(m.os.environ,{'GMAIL_CLIENT_ID':'x','GMAIL_CLIENT_SECRET':'x','GMAIL_REFRESH_TOKEN':'x',
                'SUPABASE_URL':'https://demo.supabase.co','SUPABASE_SERVICE_ROLE_KEY':'mock'}):
            def transport(url,headers,data=None):
                if url.endswith('/token'):
                    return {'scope':m.SCOPE,'access_token':'mock'}
                if url.startswith(m.GMAIL):
                    self.assertIsNone(data)
                    self.assertIn('/profile',url)
                    return {}
                self.assertTrue(url.endswith('/rpc/merge_subscription_mail'))
                self.assertEqual(json.loads(data),{'owner_id':cfg['user_id'],'events':scan()})
                return True
            with patch.object(m,'request',side_effect=transport):
                m.get_gmail()('/profile',{})
                m.publish(cfg['user_id'],scan())

    def test_transactional_notice_with_help_footer(self):
        title = '動画プラン 解約処理完了のお知らせ'
        clear = '動画プラン 解約のお手続きが完了しました。'
        footer = ' よくある質問 ご注文番号の見方 ご利用期限日まではご利用いただけます。'
        self.assertEqual(parse(clear + footer,title)['status'],'canceled')
        self.assertEqual(parse(clear + " ご利用期限日: 2026年12月7日" + footer,title)["endDate"],"2026-12-07")
        self.assertEqual(parse(clear + ' その後、再登録しました。'+footer,title)['status'],'review')
        self.assertEqual(parse(clear + footer,'解約方法')['status'],'review')
        self.assertEqual(parse('ご注文のキャンセルが完了しました。'+footer,title)['status'],'review')
        self.assertEqual(parse('動画プランの解約が完了いたしました。')['status'],'canceled')

    def test_additional_relay_result_requires_signature(self):
        sender = 'notice@store.example.invalid'
        dkim = 'mx.google.com; dkim=pass header.i=@store.example.invalid; '
        passed = 'dmarc=pass header.from=store.example.invalid'
        msg = EmailMessage()
        msg['Authentication-Results'] = dkim+passed
        msg['Authentication-Results'] = 'relay.example.invalid; dkim=pass'
        self.assertTrue(m.authenticated(msg,sender))
        self.assertFalse(m.authenticated(msg,sender,'other.invalid'))
        msg.replace_header('Authentication-Results',dkim+'dmarc=pass header.from=example.invalid')
        self.assertFalse(m.authenticated(msg,sender))
        self.assertTrue(m.authenticated(msg,sender,'example.invalid'))
        msg.replace_header('Authentication-Results','mx.google.com; '+passed)
        self.assertFalse(m.authenticated(msg,sender))
        msg.replace_header('Authentication-Results',dkim+passed)
        msg['Authentication-Results'] = dkim+passed
        self.assertFalse(m.authenticated(msg,sender))
