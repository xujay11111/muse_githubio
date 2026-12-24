// MUSE Project Page interactions: ScrollProgress, ScrollSpy, Back-to-Top, Video Chapters, 4-Tab Results, Lightbox, and Copy buttons.

(function () {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // 1. Scroll progress bar + Back-to-top visibility + ScrollSpy nav highlighting
  function initScrollUI() {
    const navLinks = [...document.querySelectorAll('.nav-links a[href^="#"]')];
    const sections = navLinks
      .map((link) => {
        const id = link.getAttribute('href').slice(1);
        const target = document.getElementById(id);
        return target ? { link, target } : null;
      })
      .filter(Boolean);

    const backToTop = document.createElement('button');
    backToTop.type = 'button';
    backToTop.className = 'back-to-top';
    backToTop.setAttribute('aria-label', 'Back to top');
    backToTop.title = 'Back to top';
    backToTop.textContent = '↑';
    backToTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
    });
    document.body.append(backToTop);

    function onScroll() {
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      const docHeight = document.documentElement.scrollHeight - document.documentElement.clientHeight;
      const pct = docHeight > 0 ? Math.min(100, Math.max(0, (scrollTop / docHeight) * 100)) : 0;
      document.documentElement.style.setProperty('--scroll-progress', `${pct}%`);

      backToTop.classList.toggle('is-visible', scrollTop > Math.max(480, window.innerHeight * 0.7));

      if (sections.length) {
        const offset = 120;
        let current = sections[0];
        for (const item of sections) {
          if (item.target.getBoundingClientRect().top <= offset) {
            current = item;
          }
        }
        sections.forEach(({ link }) => {
          const active = link === current.link && scrollTop > 120;
          link.classList.toggle('is-active', active);
          if (active) link.setAttribute('aria-current', 'true');
          else link.removeAttribute('aria-current');
        });
      }
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    onScroll();
  }

  // 2. Keyboard-accessible 4-Tab Results switcher
  function initResultsTabs() {
    const tablist = document.querySelector('[data-results-tablist]');
    if (!tablist) return;
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    const panels = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')));

    function activate(index, focusTab = false) {
      tabs.forEach((tab, i) => {
        const selected = i === index;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        if (panels[i]) panels[i].hidden = !selected;
      });
      if (focusTab) tabs[index]?.focus();
    }

    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => activate(index, false));
      tab.addEventListener('keydown', (event) => {
        let next;
        if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
        else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        if (next !== undefined) {
          event.preventDefault();
          activate(next, true);
        }
      });
    });

    activate(0, false);
  }

  // 3. Accessible Click-to-Zoom Lightbox for all paper & gallery figures
  function initFigureLightbox() {
    const figures = [...document.querySelectorAll('.figure-block img')];
    if (!figures.length) return;

    const dialog = document.createElement('dialog');
    dialog.className = 'figure-lightbox';
    dialog.setAttribute('aria-label', 'Enlarged figure preview');

    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'figure-lightbox-close';
    closeButton.textContent = 'Close (Esc)';

    const enlarged = document.createElement('img');
    const caption = document.createElement('p');
    caption.className = 'figure-lightbox-caption';

    dialog.append(closeButton, enlarged, caption);
    document.body.append(dialog);

    closeButton.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });

    figures.forEach((img) => {
      img.tabIndex = 0;
      img.setAttribute('role', 'button');
      img.setAttribute('aria-label', `Enlarge figure: ${img.alt || 'Figure'}`);
      const fig = img.closest('figure');
      const figcaptionText = fig?.querySelector('figcaption')?.textContent?.trim() || img.alt || '';

      const open = () => {
        enlarged.src = img.currentSrc || img.src;
        enlarged.alt = img.alt || '';
        caption.textContent = figcaptionText;
        caption.hidden = !figcaptionText;
        if (typeof dialog.showModal === 'function') dialog.showModal();
      };

      img.addEventListener('click', open);
      img.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      });
    });
  }

  // 4. Copy BibTeX button (present on public page only)
  function initCopyBibtex() {
    const copyButton = document.getElementById('copyBibtex');
    const bibtex = document.getElementById('bibtex');
    if (!copyButton || !bibtex) return;

    copyButton.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(bibtex.textContent);
        copyButton.textContent = 'Copied';
      } catch {
        copyButton.textContent = 'Select & copy above';
      }
      setTimeout(() => {
        copyButton.textContent = 'Copy BibTeX';
      }, 1500);
    });
  }

  // 5. Interactive Video Chapter Pills
  function initVideoChapters() {
    const video = document.querySelector('.demo-film');
    const buttons = [...document.querySelectorAll('[data-video-chapter]')];
    if (!video || !buttons.length) return;

    const chapters = buttons
      .map((btn) => ({ btn, seconds: Number(btn.dataset.videoChapter) }))
      .filter((item) => Number.isFinite(item.seconds))
      .sort((a, b) => a.seconds - b.seconds);

    function setActive(activeBtn) {
      buttons.forEach((btn) => {
        const active = btn === activeBtn;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }

    function updateFromTime(currentTime) {
      let active = null;
      for (const chapter of chapters) {
        if (currentTime + 0.25 >= chapter.seconds) active = chapter;
      }
      setActive(active ? active.btn : null);
    }

    chapters.forEach(({ btn, seconds }) => {
      btn.addEventListener('click', () => {
        setActive(btn);
        const seekAndPlay = () => {
          try {
            video.currentTime = seconds;
          } catch {}
          setActive(btn);
          const playPromise = video.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {});
          }
        };
        if (video.readyState >= 1) {
          seekAndPlay();
        } else {
          video.addEventListener('loadedmetadata', seekAndPlay, { once: true });
          video.load();
        }
      });
    });

    video.addEventListener('timeupdate', () => updateFromTime(video.currentTime));
    video.addEventListener('seeked', () => updateFromTime(video.currentTime));
  }

  // 6. Quick-Start Copy Command buttons
  async function writeClipboardText(text) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {}
    }
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.append(helper);
    helper.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {}
    helper.remove();
    return ok;
  }

  function initCopyCommandButtons() {
    const buttons = [...document.querySelectorAll('[data-copy-target]')];
    buttons.forEach((btn) => {
      const originalLabel = btn.textContent;
      let timer = null;
      btn.addEventListener('click', async () => {
        const target = document.getElementById(btn.dataset.copyTarget);
        const text = target?.textContent?.trim();
        if (!text) return;
        const ok = await writeClipboardText(text);
        btn.textContent = ok ? 'Copied' : 'Copy failed';
        btn.classList.toggle('is-copied', ok);
        clearTimeout(timer);
        timer = setTimeout(() => {
          btn.textContent = originalLabel;
          btn.classList.remove('is-copied');
        }, 1600);
      });
    });
  }

  window.addEventListener('DOMContentLoaded', () => {
    initScrollUI();
    initVideoChapters();
    initResultsTabs();
    initFigureLightbox();
    initCopyBibtex();
    initCopyCommandButtons();
  });
})();
