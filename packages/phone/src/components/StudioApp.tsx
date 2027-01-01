// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0.
// Modified by ByteLight.
import React, { useCallback, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ChevronLeft, Download, Info, PenTool,
  Settings, Users, X,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { SpellbookPanel } from './studio/SpellbookPanel';
import { AuditionCard } from './studio/AuditionCard';
import { StudioLooksPanel } from './studio/StudioLooksPanel';
import { SegmentedControl } from '../ui';
import { GifApp } from './GifApp';
import { CutoutApp } from './CutoutApp';
import {
  ACCENT_TEXT_COLOR_BY_THEME,
  ANTIGRAVITY_MODELS,
  CODEX_MODELS,
  OPENART_MODELS,
  DrawingCanvas,
  EditPanel,
  GenerationControls,
  GenerationResults,
  RefsPanel,
  SIZE_PRESETS,
  useStudioState,
  type StudioAppProps,
  type GeneratedImage,
  type StudioSection,
} from './studio';
import { RecentGalleryRail } from './studio/RecentGalleryRail';
import { StudioGalleryView } from './studio/StudioGalleryView';
import { StudioSettingsPanel } from './studio/StudioSettingsPanel';
import { ZoomableImage } from './ZoomableImage';
import { openartKey, pickAnimateModel, useOpenArtCatalog } from './studio/openart';
import { StudioSoundPanel } from './studio/StudioSoundPanel';
import { SoundStage } from './studio/SoundStage';
import { SoundWorkspaceTabs } from './studio/SoundLanding';
import { loadStudioSide, roomForWorkspace, saveStudioSide, soundTabFor, workspaceFor, type SoundRoomTab, type SoundSetup, type SoundView, type SoundWorkspace, type StudioSide } from './studio/sound';

export function StudioApp({ onClose, onJumpToMessage, themeConfig, themeMode }: StudioAppProps) {
  const colors = themeConfig[themeMode];
  const [section, setSection] = useState<StudioSection>('create');
  // Visual | Sound. Studio reopens on the side she used last.
  const [side, setSideState] = useState<StudioSide>(() => loadStudioSide());
  const [soundTab, setSoundTab] = useState<SoundRoomTab>('song');
  // Sound opens straight into a workspace (Music first), and remembers the
  // one she was in while Studio stays open.
  const [soundView, setSoundView] = useState<SoundView>('music');
  /** Use prompt / Reuse setup / Add sound hand a room its starting setup. */
  /** Bumped when Make starts a Sound run, so the room's queue shows it at once. */
  const [soundKick, setSoundKick] = useState(0);
  const [soundStart, setSoundStart] = useState<{ setup: Partial<SoundSetup>; promptOnly: boolean; nonce: number } | null>(null);
  const setSide = (next: StudioSide) => { setSideState(next); saveStudioSide(next); };
  /** The Visual section on screen, or null while Sound is showing. */
  const vis: StudioSection | null = side === 'visual' ? section : null;
  const galleryOpen = vis === 'gallery' || (side === 'sound' && soundView === 'library');
  // Create's "New look" tile opens the Spellbook straight into the Looks editor.
  const [spellbookStart, setSpellbookStart] = useState<'new' | null>(null);
  const [looksStart, setLooksStart] = useState<'new' | null>(null);

  const {
    backend, setBackend,
    drawers, selectedSubjects, oneOffRefs, setOneOffRefs, addOneOffRefs,
    viewMode, setViewMode,
    codexModel, setCodexModel,
    agyModel, setAgyModel,
    mageModel, setMageModel,
    openartModel, setOpenartModel,
    selectedSettings, settingUpload, setSettingUpload, uploadSettingPicture,
    animateStart, setAnimateStart,
    clipPick, setClipPick,
    notice,
    size, setSize,
    customWidth, setCustomWidth,
    customHeight, setCustomHeight,
    prompt, setPrompt,
    selectedStyle, setSelectedStyle,
    generating,
    activeJobs,
    enhancing,
    error,
    currentImage, setCurrentImage,
    history,
    folders, setFolders,
    crop, setCrop,
    zoom, setZoom,
    rotation, setRotation,
    brightness, setBrightness,
    contrast, setContrast,
    hue, setHue,
    cropAspect, setCropAspect,
    canvasRef,
    drawColor, setDrawColor,
    brushSize, setBrushSize,
    drawTool, setDrawTool,
    drawHistory,
    showSettings, setShowSettings,
    showStylePicker, setShowStylePicker,
    showSubjects, setShowSubjects,
    viewingImage, setViewingImage,
    uploadingFor,
    newDrawerName, setNewDrawerName,
    creatingDrawer,
    refInputRefs,
    cycleReference, removeReference,
    wordSubjects, toggleWords, defaultLookApplied, saveDrawerDescription,
    loadDrawers,
    deleteRefImage,
    createDrawer,
    renameDrawer,
    deleteDrawer,
    handleRefFileChange,
    handleGenerate,
    handleEnhance,
    handleDownload,
    selectFromHistory,
    onCropComplete,
    applyEdits,
    resetEditState,
    startDrawing,
    draw,
    stopDrawing,
    undoDraw,
    clearCanvas,
    sketchToReference,
    sendingSketch,
    reloadRecent,
  } = useStudioState({
    themeMode,
    codexModels: CODEX_MODELS,
    antigravityModels: ANTIGRAVITY_MODELS,
    openartModels: OPENART_MODELS,
    sizePresets: SIZE_PRESETS,
  });

  // The live catalog loads when OpenArt is the engine, or when the gallery
  // could ask for it (Animate this).
  const openart = useOpenArtCatalog(backend === 'openart' || galleryOpen);

  /** Gallery "Animate this": Create opens on OpenArt video with the picture
   *  as the first frame. The model is the owner's starred video model that can start
   *  from a picture, else the first such model in OpenArt's order (never
   *  picked by price). */
  const animateThis = useCallback(async (image: GeneratedImage) => {
    const catalog = openart.catalog ?? await openart.reload();
    const model = catalog ? pickAnimateModel(catalog.models, openart.favorites) : null;
    setBackend('openart');
    setOpenartModel(openartKey('video', model?.id ?? 'pixverseV6'));
    setAnimateStart({ filename: image.id, src: image.src });
    setPrompt(image.sourcePrompt ?? image.prompt ?? '');
    setViewMode('generate');
    setSection('create');
    window.setTimeout(() => document.getElementById('bytelight-studio-prompt')?.focus(), 80);
  }, [openart, setBackend, setOpenartModel, setAnimateStart, setPrompt, setViewMode]);

  const focusPrompt = () => {
    window.setTimeout(() => document.getElementById('bytelight-studio-prompt')?.focus(), 80);
  };

  const usePrompt = useCallback((image: GeneratedImage, includeSetup: boolean) => {
    if (includeSetup) selectFromHistory(image);
    setPrompt(image.sourcePrompt ?? image.prompt ?? '');
    // New assets retain the selected style separately. Legacy assets contain
    // only the already-expanded prompt, so clearing style prevents duplication.
    setSelectedStyle(image.sourcePrompt ? (image.styleId ?? '') : '');
    setViewMode('generate');
    setSection('create');
    focusPrompt();
  }, [selectFromHistory, setPrompt, setSelectedStyle, setViewMode]);

  const changeSection = (next: StudioSection) => {
    setSpellbookStart(null);
    setLooksStart(null);
    setViewMode('generate');
    setSection(next);
  };

  const openNewLook = () => {
    setLooksStart('new');
    setViewMode('generate');
    setSection('looks');
  };

  const changeSoundTab = (next: SoundRoomTab) => {
    setViewMode('generate');
    setSoundTab(next);
    setSoundView(workspaceFor(next));
  };

  const openWorkspace = (view: SoundWorkspace) => {
    setViewMode('generate');
    setSoundTab((cur) => roomForWorkspace(view, cur));
    setSoundView(view);
  };

  /** Open a Sound room with a saved setup (Use prompt, Reuse setup) or a
   *  picked video (Add sound on a gallery video card). */
  const openSound = (setup: Partial<SoundSetup>, promptOnly: boolean) => {
    setViewMode('generate');
    setSide('sound');
    const tab = setup.room ? soundTabFor(setup as SoundSetup) : 'song';
    setSoundTab(tab);
    setSoundView(workspaceFor(tab));
    setSoundStart({ setup, promptOnly, nonce: Date.now() });
  };

  const sectionTabs = (
    <div className={cn('mb-4 space-y-2 rounded-2xl border p-2 backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
      <SegmentedControl
        options={[
          { value: 'visual', label: 'Visual' },
          { value: 'sound', label: 'Sound' },
        ]}
        value={side}
        onChange={(next) => { setViewMode('generate'); setSide(next); }}
        colors={colors}
        className="[&>button]:flex-1"
      />
      {side === 'visual' ? (
        <SegmentedControl
          options={[
            { value: 'create', label: 'Create' },
            { value: 'looks', label: 'Looks' },
            { value: 'spellbook', label: 'Spellbook' },
            { value: 'gif', label: 'GIF Lab' },
            { value: 'cutout', label: 'Cutout' },
            { value: 'gallery', label: 'Gallery' },
          ]}
          value={section}
          onChange={changeSection}
          colors={colors}
          className="scrollbar-hide flex-nowrap overflow-x-auto"
        />
      ) : (
        <SoundWorkspaceTabs colors={colors} value={soundView} onChange={openWorkspace} />
      )}
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      className={cn("absolute inset-0 flex flex-col z-20")}
    >
      {/* Header */}
      <header
        className={cn("bytelight-shell-header flex items-center gap-3 px-4 pb-3", colors.pageBg)}
        style={{ paddingTop: 'calc(var(--sat) + 0.75rem)', borderBottom: 'none' }}
      >
        <button
          onClick={viewMode === 'generate' ? onClose : () => setViewMode('generate')}
          className={cn("p-1.5 rounded-full transition-colors", colors.textMuted, "hover:bg-black/10 dark:hover:bg-white/10")}
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="flex-1">
          <h1 className={cn("text-lg font-semibold", colors.textMain)}>
            {viewMode === 'edit' ? 'Edit Image' : viewMode === 'draw' ? 'Sketch' : viewMode === 'refs' ? 'References' : viewMode === 'settings' ? 'Studio settings' : 'Studio'}
          </h1>
        </div>
        {viewMode === 'generate' && vis === 'create' && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => { setViewMode('refs'); loadDrawers(); }}
              className={cn("p-2 rounded-full transition-colors", colors.textMuted, "hover:bg-black/10 dark:hover:bg-white/10")}
              title="References"
            >
              <Users className="w-5 h-5" />
            </button>
            <button
              onClick={() => setViewMode('draw')}
              className={cn("p-2 rounded-full transition-colors", colors.textMuted, "hover:bg-black/10 dark:hover:bg-white/10")}
              title="Sketch"
            >
              <PenTool className="w-5 h-5" />
            </button>
            <button
              onClick={() => setViewMode('settings')}
              className={cn("p-2 rounded-full transition-colors", colors.textMuted, "hover:bg-black/10 dark:hover:bg-white/10")}
              title="Studio settings"
            >
              <Settings className="w-5 h-5" />
            </button>
            <button
              onClick={() => setShowSettings(true)}
              className={cn("p-2 rounded-full transition-colors", colors.textMuted, "hover:bg-black/10 dark:hover:bg-white/10")}
              title="About the backends"
            >
              {/* Info, not a gear: the panel behind this explains what each backend
                  is and changes no setting. */}
              <Info className="w-5 h-5" />
            </button>
          </div>
        )}
        {viewMode === 'edit' && (
          <button
            onClick={applyEdits}
            className="px-4 py-1.5 rounded-full text-sm font-medium"
            style={{ backgroundColor: colors.accent, color: ACCENT_TEXT_COLOR_BY_THEME[themeMode] }}
          >
            Apply
          </button>
        )}
      </header>

      {/* Rendered INSIDE each section's scroll container rather than pinned above
          them, so it scrolls away with the page like every other app's nav row.
          Studio has four separate scrollers (create, gif, cutout, and the gallery
          component), which is why this is a variable handed to each of them
          instead of one element sitting up here. */}

      {/* Edit Mode */}
      {viewMode === 'edit' && currentImage && (
        <EditPanel
          colors={colors}
          themeMode={themeMode}
          currentImage={currentImage}
          crop={crop}
          setCrop={setCrop}
          zoom={zoom}
          setZoom={setZoom}
          rotation={rotation}
          setRotation={setRotation}
          brightness={brightness}
          setBrightness={setBrightness}
          contrast={contrast}
          setContrast={setContrast}
          hue={hue}
          setHue={setHue}
          cropAspect={cropAspect}
          setCropAspect={setCropAspect}
          onCropComplete={onCropComplete}
          resetEditState={resetEditState}
        />
      )}

      {/* Draw Mode */}
      {viewMode === 'draw' && (
        <DrawingCanvas
          colors={colors}
          themeMode={themeMode}
          canvasRef={canvasRef}
          drawTool={drawTool}
          setDrawTool={setDrawTool}
          drawColor={drawColor}
          setDrawColor={setDrawColor}
          brushSize={brushSize}
          setBrushSize={setBrushSize}
          drawHistory={drawHistory}
          startDrawing={startDrawing}
          draw={draw}
          stopDrawing={stopDrawing}
          undoDraw={undoDraw}
          clearCanvas={clearCanvas}
          sketchToReference={sketchToReference}
          sendingSketch={sendingSketch}
          referenceDrawerLabel={drawers[0]?.label}
          error={error}
        />
      )}

      {/* Refs Mode */}
      {viewMode === 'refs' && (
        <RefsPanel
          colors={colors}
          themeMode={themeMode}
          drawers={drawers}
          uploadingFor={uploadingFor}
          refInputRefs={refInputRefs}
          handleRefFileChange={handleRefFileChange}
          deleteRefImage={deleteRefImage}
          renameDrawer={renameDrawer}
          saveDrawerDescription={saveDrawerDescription}
          deleteDrawer={deleteDrawer}
          newDrawerName={newDrawerName}
          setNewDrawerName={setNewDrawerName}
          createDrawer={createDrawer}
          creatingDrawer={creatingDrawer}
          error={error}
        />
      )}

      {/* Settings Mode */}
      {viewMode === 'settings' && (
        <StudioSettingsPanel
          colors={colors}
          themeMode={themeMode}
          onEngineSwitched={(engine) => {
            // Create only drives the engines it has controls for; the others are
            // still valid server defaults for images drawn from chat.
            if (engine === 'codex' || engine === 'antigravity' || engine === 'openart' || engine === 'mage') setBackend(engine);
          }}
        />
      )}

      {/* Create */}
      {viewMode === 'generate' && vis === 'create' && (
        <div className="bytelight-app-body flex-1 overflow-y-auto p-4 space-y-4">
          {sectionTabs}
          <GenerationControls
            colors={colors}
            themeMode={themeMode}
            backend={backend}
            setBackend={setBackend}
            codexModel={codexModel}
            setCodexModel={setCodexModel}
            agyModel={agyModel}
            setAgyModel={setAgyModel}
            mageModel={mageModel}
            setMageModel={setMageModel}
            openartModel={openartModel}
            setOpenartModel={setOpenartModel}
            size={size}
            setSize={setSize}
            customWidth={customWidth}
            setCustomWidth={setCustomWidth}
            customHeight={customHeight}
            setCustomHeight={setCustomHeight}
            drawers={drawers}
            selectedSubjects={selectedSubjects}
            selectedSettings={selectedSettings}
            cycleReference={cycleReference}
            wordSubjects={wordSubjects}
            defaultLookApplied={defaultLookApplied}
            toggleWords={toggleWords}
            removeReference={removeReference}
            oneOffRefs={oneOffRefs}
            setOneOffRefs={setOneOffRefs}
            addOneOffRefs={addOneOffRefs}
            showSubjects={showSubjects}
            setShowSubjects={setShowSubjects}
            prompt={prompt}
            setPrompt={setPrompt}
            selectedStyle={selectedStyle}
            setSelectedStyle={setSelectedStyle}
            onNewLook={openNewLook}
            showStylePicker={showStylePicker}
            setShowStylePicker={setShowStylePicker}
            generating={generating}
            handleGenerate={handleGenerate}
            enhancing={enhancing}
            handleEnhance={handleEnhance}
            error={error}
            openart={openart}
            settingUpload={settingUpload}
            setSettingUpload={setSettingUpload}
            uploadSettingPicture={uploadSettingPicture}
            animateStart={animateStart}
            setAnimateStart={setAnimateStart}
            clipPick={clipPick}
            setClipPick={setClipPick}
            notice={notice}
          />
          <GenerationResults
            colors={colors}
            themeMode={themeMode}
            currentImage={currentImage}
            setViewMode={setViewMode}
            setViewingImage={setViewingImage}
            handleDownload={handleDownload}
            setPrompt={setPrompt}
          />
          {activeJobs.length > 0 && (
            <div className={cn("p-3 rounded-2xl border backdrop-blur-md", colors.panelBg, colors.panelBorder)}>
              <label className={cn("text-xs font-medium uppercase tracking-wide mb-2 block", colors.textMuted)}>
                Queue ({activeJobs.length})
              </label>
              <div className="space-y-1.5">
                {activeJobs.map((job, i) => (
                  <div
                    key={job.id}
                    className={cn("flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs", colors.panelBorder)}
                    style={{ backgroundColor: 'rgba(0,0,0,0.1)' }}
                  >
                    <div
                      className={cn("w-2 h-2 rounded-full", job.status === 'running' ? "animate-pulse" : "")}
                      style={{ backgroundColor: job.status === 'running' ? colors.accent : 'rgba(128,128,128,0.5)' }}
                    />
                    <span className={cn("flex-1 truncate", colors.textMuted)}>
                      {i === 0 && job.status === 'running' ? 'Generating...' : `#${i + 1} queued`}
                    </span>
                    <span className={cn("truncate max-w-[120px]", colors.textMuted)} title={job.prompt}>
                      {job.prompt.slice(0, 30)}{job.prompt.length > 30 ? '...' : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          <RecentGalleryRail
            colors={colors}
            images={history}
            currentImage={currentImage}
            onSelect={selectFromHistory}
            onOpenGallery={() => setSection('gallery')}
          />
        </div>
      )}

      {/* GIF Lab stays mounted while Studio is open so a section switch does
          not tear down the working frame set or optimizer controls. */}
      {viewMode === 'generate' && (
        <>
          <div className={cn(vis === 'gif' ? 'bytelight-app-body min-h-0 flex-1 overflow-y-auto p-4' : 'hidden')}>
            {vis === 'gif' && sectionTabs}
            <GifApp embedded active={vis === 'gif'} onClose={() => setSection('create')} themeConfig={themeConfig} themeMode={themeMode} />
          </div>
          <div className={cn(vis === 'cutout' ? 'bytelight-app-body min-h-0 flex-1 overflow-y-auto p-4' : 'hidden')}>
            {vis === 'cutout' && sectionTabs}
            <CutoutApp active={vis === 'cutout'} themeConfig={themeConfig} themeMode={themeMode} />
          </div>
        </>
      )}

      {viewMode === 'generate' && vis === 'looks' && (
        <StudioLooksPanel colors={colors} themeMode={themeMode} topSlot={sectionTabs} startWith={looksStart} onBack={() => changeSection('create')} />
      )}

      {viewMode === 'generate' && vis === 'spellbook' && (
        <SpellbookPanel active={vis === 'spellbook'} colors={colors} themeMode={themeMode} topSlot={sectionTabs} openLooks={spellbookStart} />
      )}

      {viewMode === 'generate' && side === 'sound' && soundView !== 'library' && soundTab !== 'gallery' && (
        <StudioSoundPanel
          colors={colors}
          themeMode={themeMode}
          topSlot={(soundView === 'music' || soundView === 'effects')
            ? <>{sectionTabs}<AuditionCard colors={colors} /></>
            : sectionTabs}
          room={soundTab}
          start={soundStart}
          onStarted={() => setSoundKick((n) => n + 1)}
          onRoom={changeSoundTab}
          afterCard={(
            <SoundStage
              colors={colors}
              themeMode={themeMode}
              kick={soundKick}
              onDownload={handleDownload}
              onReuse={(item) => { if (item.sound) openSound(item.sound, false); }}
              onOpenGallery={() => changeSoundTab('gallery')}
            />
          )}
        />
      )}

      {viewMode === 'generate' && galleryOpen && (
        <StudioGalleryView
          topSlot={sectionTabs}
          colors={colors}
          themeMode={themeMode}
          drawers={drawers}
          folders={folders}
          setFolders={setFolders}
          onUsePrompt={(image) => (image.sound ? openSound(image.sound, true) : usePrompt(image, false))}
          onReuseSetup={(image) => (image.sound ? openSound(image.sound, false) : usePrompt(image, true))}
          side={side}
          onAddSound={(image) => openSound({ room: 'video', engine: 'openart', videoKind: 'sound', sourceVideo: image.id }, false)}
          onDownload={handleDownload}
          onGalleryChanged={() => { void reloadRecent().catch(() => undefined); }}
          onJumpToMessage={onJumpToMessage}
          onAnimate={(image) => { void animateThis(image); }}
        />
      )}

      {/* Full-screen preview for the current Create result. Gallery has its
          own metadata-rich viewer. */}
      <AnimatePresence>
        {viewMode === 'generate' && vis === 'create' && viewingImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-40 flex flex-col bg-black/95 text-white"
          >
            <div className="flex items-center justify-between p-4" style={{ paddingTop: 'calc(var(--sat) + 0.75rem)' }}>
              <button type="button" onClick={() => setViewingImage(null)} className="rounded-full bg-white/10 p-2"><X className="h-5 w-5" /></button>
              <button type="button" onClick={() => handleDownload(viewingImage)} className="rounded-full bg-white/10 p-2"><Download className="h-4 w-4" /></button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center p-4">
              {viewingImage.mediaType === 'video'
                ? <video src={viewingImage.src} className="max-h-full max-w-full" controls loop playsInline autoPlay />
                : <ZoomableImage src={viewingImage.src} alt={viewingImage.prompt} className="rounded-xl" />}
            </div>
            <div className="space-y-3 border-t border-white/10 p-4 pb-[calc(var(--sab)+1rem)]">
              <p className="max-h-24 overflow-y-auto whitespace-pre-wrap text-sm">{viewingImage.prompt}</p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => { setViewingImage(null); usePrompt(viewingImage, false); }} className="rounded-xl py-2.5 text-xs font-semibold" style={{ backgroundColor: colors.accent, color: ACCENT_TEXT_COLOR_BY_THEME[themeMode] }}>Use prompt</button>
                <button type="button" onClick={() => { setViewingImage(null); usePrompt(viewingImage, true); }} className="rounded-xl bg-white/10 py-2.5 text-xs font-semibold">Reuse setup</button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Settings Modal */}
      <AnimatePresence>
        {showSettings && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-30 flex items-center justify-center p-6">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowSettings(false)} />
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className={cn("relative w-full max-w-sm rounded-2xl border p-6 space-y-4", colors.panelBg, colors.panelBorder)}>
              <div className="flex items-center justify-between">
                <h2 className={cn("text-lg font-semibold", colors.textMain)}>Backends</h2>
                <button onClick={() => setShowSettings(false)} className={colors.textMuted}><X className="w-5 h-5" /></button>
              </div>
              <div className={cn("p-3 rounded-lg text-xs space-y-2", colors.panelBorder, "border")}>
                <p className={colors.textMain}><strong>Codex:</strong> Paints on your ChatGPT plan. Supports reference subjects from your drawers.</p>
                <p className={colors.textMain}><strong>Gemini:</strong> Paints on your Google AI plan, through the Antigravity app on the house. Supports reference subjects from your drawers.</p>
                <p className={colors.textMain}><strong>Mage:</strong> Pays in your Mage Gems, per picture. Your Gems and each model's price show before you paint.</p>
                <p className={colors.textMain}><strong>OpenArt:</strong> Images and video against your OpenArt credits. Trained character models live here.</p>
              </div>
              <button onClick={() => setShowSettings(false)} className="w-full py-2.5 rounded-xl font-semibold text-sm" style={{ backgroundColor: colors.accent, color: ACCENT_TEXT_COLOR_BY_THEME[themeMode] }}>Done</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
