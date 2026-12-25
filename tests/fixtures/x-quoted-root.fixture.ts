// Reduced from the reported /landiantech/status/2119727913243414747 detail
// page. X renders the quote's unlinked <time> BEFORE the focal post's own
// timestamp link; the first <time> in the article is not the article's date.
export function quotedRootFixture(linkedQuoteTime = false) {
  const time = '<time datetime="2026-11-09T07:27:11.000Z">Nov 9</time>';
  return `<article data-testid="tweet" id="quoted-root">
    <div data-testid="User-Name"><a href="/landiantech">蓝点网</a><a href="/landiantech">@landiantech</a></div>
    <div data-testid="tweetText">只要你的脸皮够。。🤣🤣🤣🤣🤣</div>
    <div role="link" tabindex="0">
      <div data-testid="User-Name"><a href="/Weixin_WeChat">WeChat</a><a href="/Weixin_WeChat">@Weixin_WeChat</a>
        ${linkedQuoteTime ? `<a href="/Weixin_WeChat/status/2119693000000000000">${time}</a>` : time}
      </div>
      <div>Replying to <a href="/elonmusk">@elonmusk</a></div>
      <div data-testid="tweetText">Thanks 😉</div>
    </div>
    <a href="/landiantech/status/2119727913243414747" aria-label="5:44 PM · Nov 9, 2026">
      <time datetime="2026-11-09T09:44:51.000Z">5:44 PM · Nov 9, 2026</time>
    </a>
    <div role="group"></div>
  </article>`;
}

export const QUOTED_ROOT_COMMENT = `<article data-testid="tweet" id="quoted-root-comment">
  <div data-testid="User-Name"><a href="/china_TCL">Peter</a><a href="/china_TCL">@china_TCL</a></div>
  <div>Replying to <a href="/landiantech">@landiantech</a></div>
  <div data-testid="tweetText">中专生，看看这是什么：</div>
  <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/comment-table.jpg?name=large"></div>
  <a href="/china_TCL/status/2119765663921459555"><time datetime="2026-11-09T12:14:00.000Z">8:14 PM</time></a>
  <div role="group"></div>
</article>`;

// Timeline reproduction: the author of the embedded quote also wrote the
// reply. Only the outer posts are joined. Parent and quote IDs are synthetic.
export const SAM_REPLY_PATH = '/sama/status/2135843920395616380';
const line = '<div style="width:2px;height:12px;background-color:rgb(47,51,54);margin-left:19px"></div>';
const avatar = '<div data-testid="Tweet-User-Avatar" style="width:40px;height:40px"></div>';
export const TIMELINE_PARENT = `<div data-testid="cellInnerDiv">
  <article data-testid="tweet" id="timeline-parent" style="display:flex">
    <div style="display:flex;flex-direction:column">${avatar}<div style="width:2px;height:12px;flex-grow:1;background-color:rgb(47,51,54);margin:4px 0 0 19px"></div></div>
    <div style="max-width:510px">
      <div data-testid="User-Name"><a href="/DhruvvSaroha">Dhruv Saroha</a><a href="/DhruvvSaroha">@DhruvvSaroha</a>
        <a href="/DhruvvSaroha/status/200"><time>12h</time></a></div>
      <div data-testid="tweetText">you're gay if you don't release Astra 6.4 in 30 days<br>如果你不在 30 天内发布 Astra 6.4，你就是同性恋</div>
      <div role="link" tabindex="0">
        <div data-testid="User-Name"><a href="/sama">Sam Altman</a><a href="/sama">@sama</a>
          <a href="/sama/status/100"><time>12h</time></a></div>
        <div data-testid="tweetText">This is an urgent moment for AI. Models are now smarter than people in some important ways, and this is a qualitative shift that requires the attention of the federal government.<br><br>To be clear, OpenAI’s commitment to safety does not depend on whether or how governments regulate<br>这是 AI 的关键时刻。模型现在在某些重要方面已经比人更聪明，这是一种质的变化，需要联邦政府关注。<br><br>需要明确的是，OpenAI 对安全的承诺并不取决于政府是否或如何监管</div>
      </div>
      <div role="group"></div>
    </div>
  </article></div>`;
export const TIMELINE_REPLY = `<div data-testid="cellInnerDiv">
  <article data-testid="tweet" id="timeline-reply">
    <div class="thread-header">${line}</div>
    <div style="display:flex">
      <div>${avatar}</div>
      <div>
        <div data-testid="User-Name"><a href="/sama">Sam Altman</a><a href="/sama">@sama</a>
          <a href="${SAM_REPLY_PATH}"><time datetime="2026-12-24T05:04:00+08:00">12h</time></a></div>
        <div data-testid="tweetText">ok<br>好的</div>
        <div role="group"></div>
      </div>
    </div>
  </article></div>`;
