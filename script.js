import { pipeline, env } from '@xenova/transformers';

// Disable local model loading, use remote models
env.allowRemoteModels = true;
env.allowLocalModels = false;

class AudioCaptioner {
    constructor() {
        this.audioPlayer = document.getElementById('audioPlayer');
        this.playPauseBtn = document.getElementById('playPauseBtn');
        this.captionBtn = document.getElementById('captionBtn');
        this.captionsDisplay = document.getElementById('captionsDisplay');
        this.captionsHistory = document.getElementById('captionsHistory');
        this.playerSection = document.getElementById('playerSection');
        this.audioFile = document.getElementById('audioFile');
        this.downloadBtn = document.getElementById('downloadBtn');
        
        // Voice cloning elements
        this.voiceFile = document.getElementById('voiceFile');
        this.voiceStatus = document.getElementById('voiceStatus');
        this.textInput = document.getElementById('textInput');
        this.generateSpeechBtn = document.getElementById('generateSpeechBtn');
        this.useCaptionedVoiceBtn = document.getElementById('useCaptionedVoiceBtn');
        
        this.transcriber = null;
        this.isProcessing = false;
        this.captions = [];
        this.currentAudioFile = null;
        this.voiceSample = null;
        this.isGeneratingSpeech = false;
        
        this.initializeEventListeners();
        this.initializeTranscriber();
    }
    
    initializeEventListeners() {
        this.audioFile.addEventListener('change', (e) => this.handleFileUpload(e));
        this.playPauseBtn.addEventListener('click', () => this.togglePlayPause());
        this.captionBtn.addEventListener('click', () => this.generateCaptions());
        this.downloadBtn.addEventListener('click', () => this.downloadCaptions());
        
        // Voice cloning event listeners
        this.voiceFile.addEventListener('change', (e) => this.handleVoiceUpload(e));
        this.generateSpeechBtn.addEventListener('click', () => this.generateSpeech());
        this.useCaptionedVoiceBtn.addEventListener('click', () => this.useCaptionedVoice());
        this.textInput.addEventListener('input', () => this.updateGenerateButton());
        
        this.audioPlayer.addEventListener('play', () => this.updatePlayButton(false));
        this.audioPlayer.addEventListener('pause', () => this.updatePlayButton(true));
        this.audioPlayer.addEventListener('ended', () => this.updatePlayButton(true));
        this.audioPlayer.addEventListener('timeupdate', () => this.updateCurrentCaption());
    }
    
    async fileToDataURL(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = (error) => reject(error);
            reader.readAsDataURL(file);
        });
    }

    async blobUrlToDataURL(blobUrl) {
        try {
            const response = await fetch(blobUrl);
            if (!response.ok) {
                throw new Error(`Failed to fetch blob: ${response.statusText}`);
            }
            const blob = await response.blob();
            return this.fileToDataURL(blob); // Re-use fileToDataURL for blob
        } catch (error) {
            console.error('Error converting blob URL to Data URL:', error);
            throw error;
        }
    }
    
    async initializeTranscriber() {
        try {
            // Initialize the transcription pipeline
            this.transcriber = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en');
        } catch (error) {
            console.error('Failed to initialize transcriber:', error);
        }
    }
    
    handleFileUpload(event) {
        const file = event.target.files[0];
        if (!file) return;
        
        this.currentAudioFile = file;
        const url = URL.createObjectURL(file);
        this.audioPlayer.src = url;
        this.playerSection.classList.add('active');
        
        // Clear previous captions
        this.captions = [];
        this.updateCaptionsDisplay('Upload complete! Click "Generate Captions" to transcribe the audio.');
        this.updateCaptionsHistory();
        
        // Reset caption button and hide download button
        this.captionBtn.innerHTML = `
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z"></path>
            </svg>
            Generate Captions
        `;
        this.captionBtn.classList.remove('active', 'processing');
        this.downloadBtn.style.display = 'none';
        
        // Show "Use Captioned Voice" button if captions were generated
        if (this.captions.length > 0) {
            this.useCaptionedVoiceBtn.style.display = 'flex';
        }
    }
    
    handleVoiceUpload(event) {
        const file = event.target.files[0];
        if (!file) return;
        
        this.voiceSample = file;
        this.voiceStatus.textContent = `Voice sample uploaded: ${file.name}`;
        this.voiceStatus.classList.add('success');
        this.updateGenerateButton();
    }
    
    updateGenerateButton() {
        const hasVoice = this.voiceSample !== null;
        const hasText = this.textInput.value.trim().length > 0;
        this.generateSpeechBtn.disabled = !hasVoice || !hasText || this.isGeneratingSpeech;
    }
    
    async generateSpeech() {
        if (this.isGeneratingSpeech || !this.textInput.value.trim()) return;
        // Check for voiceSample existence is implicitly handled by button disable state,
        // but an explicit check here is good for robustness.
        if (!this.voiceSample) {
            this.showError('No voice sample has been uploaded or selected.');
            return;
        }
        
        this.isGeneratingSpeech = true;
        this.generateSpeechBtn.classList.add('generating');
        this.generateSpeechBtn.innerHTML = `
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="10"></circle>
                <path d="M12 6v6l4 2"></path>
            </svg>
            Generating...
        `;
        this.generateSpeechBtn.disabled = true; // Disable while generating
        
        try {
            const text = this.textInput.value.trim();
            let voiceSampleInputForApi;

            if (this.voiceSample instanceof File) {
                this.updateCaptionsDisplay('Preparing voice sample (converting to Data URL)...');
                voiceSampleInputForApi = await this.fileToDataURL(this.voiceSample);
            } else if (typeof this.voiceSample === 'string') {
                if (this.voiceSample.startsWith('blob:')) {
                    this.updateCaptionsDisplay('Preparing voice sample (converting blob to Data URL)...');
                    voiceSampleInputForApi = await this.blobUrlToDataURL(this.voiceSample);
                } else {
                    voiceSampleInputForApi = this.voiceSample; // Assumed to be a public URL
                }
            } else {
                throw new Error('Voice sample is in an unexpected format.');
            }

            if (!voiceSampleInputForApi) {
                 throw new Error('Failed to prepare voice sample for the API.');
            }
            
            this.updateCaptionsDisplay('Generating speech... This may take a moment.');
            // Generate speech using the voice sample
            const result = await websim.textToSpeech({
                text: text,
                voice_sample: voiceSampleInputForApi
            });
            
            // Set the generated audio as the current audio
            this.audioPlayer.src = result.url;
            this.playerSection.classList.add('active');
            
            // Create a virtual file for the generated audio
            this.currentAudioFile = {
                name: 'generated_speech.wav',
                type: 'audio/wav'
            };
            
            // Clear previous captions
            this.captions = [];
            this.updateCaptionsDisplay('Speech generated successfully! Click "Generate Captions" to transcribe the generated audio.');
            this.updateCaptionsHistory();
            
            // Reset caption button
            this.captionBtn.innerHTML = `
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z"></path>
                </svg>
                Generate Captions
            `;
            this.captionBtn.classList.remove('active', 'processing');
            this.downloadBtn.style.display = 'none';
            
        } catch (error) {
            console.error('Speech generation error:', error);
            this.showError('Failed to generate speech: ' + (error.message || 'Unknown error'));
        } finally {
            this.isGeneratingSpeech = false;
            this.generateSpeechBtn.classList.remove('generating');
            this.generateSpeechBtn.innerHTML = `
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polygon points="11,5 6,9 2,9 2,15 6,15 11,19 11,5"></polygon>
                    <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                </svg>
                Generate Speech
            `;
            this.updateGenerateButton(); // Re-evaluates disabled state
        }
    }
    
    useCaptionedVoice() {
        if (!this.currentAudioFile) return;
        
        // Use the current audio player source as the voice sample
        this.voiceSample = this.audioPlayer.src;
        this.voiceStatus.textContent = `Voice sample set from captioned audio: ${this.currentAudioFile.name || 'generated audio'}`;
        this.voiceStatus.classList.add('success');
        this.updateGenerateButton();
    }
    
    async generateCaptions() {
        if (this.isProcessing || !this.currentAudioFile) return;
        
        if (!this.transcriber) {
            this.showError('Transcriber is still loading. Please wait a moment and try again.');
            return;
        }
        
        // Clear previous captions display
        this.captionsDisplay.innerHTML = '';
        
        this.isProcessing = true;
        this.captionBtn.classList.add('processing');
        this.captionBtn.innerHTML = `
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="10"></circle>
                <path d="M12 6v6l4 2"></path>
            </svg>
            Processing...
        `;
        
        // Add progress bar
        const progressBar = document.createElement('div');
        progressBar.className = 'progress-bar';
        progressBar.innerHTML = '<div class="progress-fill"></div>';
        this.captionsDisplay.appendChild(progressBar);
        
        try {
            this.updateCaptionsDisplay('Converting audio file...');
            
            // Convert audio file to the format expected by the model
            let audioBuffer;
            if (this.currentAudioFile.name === 'generated_speech.wav') {
                // For generated speech, we need to fetch the audio from the URL
                audioBuffer = await this.convertAudioFromUrl(this.audioPlayer.src);
            } else {
                audioBuffer = await this.convertAudioFile(this.currentAudioFile);
            }
            
            this.updateCaptionsDisplay('Transcribing audio... This may take a moment.');
            
            // Transcribe the audio with word-level timestamps
            const result = await this.transcriber(audioBuffer, {
                return_timestamps: "word",
                chunk_length_s: 30,
                stride_length_s: 5,
            });
            
            // Process the results into timed captions
            this.captions = this.processTranscriptionResult(result);
            
            this.captionBtn.classList.remove('processing');
            this.captionBtn.classList.add('active');
            this.captionBtn.innerHTML = `
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M20 6L9 17l-5-5"></path>
                </svg>
                Captions Ready
            `;
            
            this.updateCaptionsDisplay('Captions generated successfully! Play the audio to see synchronized captions.');
            this.updateCaptionsHistory();
            
            // Show download button and "Use Captioned Voice" button
            this.downloadBtn.style.display = 'flex';
            this.useCaptionedVoiceBtn.style.display = 'flex';
            
        } catch (error) {
            console.error('Transcription error:', error);
            this.showError('Failed to transcribe audio: ' + error.message);
            this.captionBtn.classList.remove('processing');
        } finally {
            this.isProcessing = false;
            // Remove progress bar
            const progressBar = this.captionsDisplay.querySelector('.progress-bar');
            if (progressBar) progressBar.remove();
        }
    }
    
    async convertAudioFile(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = async (e) => {
                try {
                    const arrayBuffer = e.target.result;
                    const audioContext = new (window.AudioContext || window.webkitAudioContext)();
                    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
                    
                    // Convert to mono and resample to 16kHz (required by Whisper)
                    const sampleRate = 16000;
                    const length = Math.floor(audioBuffer.duration * sampleRate);
                    const result = new Float32Array(length);
                    
                    // Get the first channel (mono)
                    const inputData = audioBuffer.getChannelData(0);
                    const ratio = inputData.length / length;
                    
                    for (let i = 0; i < length; i++) {
                        const index = Math.floor(i * ratio);
                        result[i] = inputData[index];
                    }
                    
                    resolve(result);
                } catch (error) {
                    reject(error);
                }
            };
            reader.onerror = reject;
            reader.readAsArrayBuffer(file);
        });
    }
    
    async convertAudioFromUrl(url) {
        return new Promise(async (resolve, reject) => {
            try {
                const response = await fetch(url);
                const arrayBuffer = await response.arrayBuffer();
                const audioContext = new (window.AudioContext || window.webkitAudioContext)();
                const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
                
                // Convert to mono and resample to 16kHz (required by Whisper)
                const sampleRate = 16000;
                const length = Math.floor(audioBuffer.duration * sampleRate);
                const result = new Float32Array(length);
                
                // Get the first channel (mono)
                const inputData = audioBuffer.getChannelData(0);
                const ratio = inputData.length / length;
                
                for (let i = 0; i < length; i++) {
                    const index = Math.floor(i * ratio);
                    result[i] = inputData[index];
                }
                
                resolve(result);
            } catch (error) {
                reject(error);
            }
        });
    }
    
    processTranscriptionResult(result) {
        if (!result.chunks) return [];
        
        const words = [];
        result.chunks.forEach(chunk => {
            if (chunk.timestamp && chunk.timestamp.length >= 2) {
                words.push({
                    text: chunk.text.trim(),
                    start: chunk.timestamp[0],
                    end: chunk.timestamp[1]
                });
            }
        });
        
        return words.filter(word => word.text.length > 0);
    }
    
    updateCurrentCaption() {
        if (this.captions.length === 0) return;
        
        const currentTime = this.audioPlayer.currentTime;
        
        // Find the index of the last word that should be visible
        let lastWordIndex = -1;
        for (let i = 0; i < this.captions.length; i++) {
            if (currentTime >= this.captions[i].start) {
                lastWordIndex = i;
            } else {
                break;
            }
        }
        
        if (lastWordIndex >= 0) {
            // Check if we need to add more words
            const currentWordCount = this.captionsDisplay.querySelectorAll('.caption-word').length;
            const shouldShowWords = lastWordIndex + 1;
            
            if (shouldShowWords > currentWordCount) {
                // Add new words one by one
                for (let i = currentWordCount; i < shouldShowWords; i++) {
                    this.addWordToDisplay(this.captions[i].text);
                }
            }
        }
    }
    
    addWordToDisplay(word) {
        let currentCaptionDiv = this.captionsDisplay.querySelector('.current-caption');
        
        if (!currentCaptionDiv) {
            currentCaptionDiv = document.createElement('div');
            currentCaptionDiv.className = 'current-caption';
            this.captionsDisplay.innerHTML = '';
            this.captionsDisplay.appendChild(currentCaptionDiv);
        }
        
        const wordSpan = document.createElement('span');
        wordSpan.className = 'caption-word';
        wordSpan.textContent = word;
        currentCaptionDiv.appendChild(wordSpan);
    }
    
    updateCaptionsDisplay(text) {
        if (text.trim() && !text.includes('Error:') && !text.includes('generated successfully') && !text.includes('Converting') && !text.includes('Transcribing') && !text.includes('Upload complete')) {
            // For live captions, don't replace - words are added individually
            return;
        } else {
            // For status messages, replace content
            this.captionsDisplay.innerHTML = `<p class="placeholder-text">${text || 'Captions will appear here when you start the captioning...'}</p>`;
        }
    }
    
    updateCaptionsHistory() {
        // Group words into sentences for history display
        const sentences = [];
        let currentSentence = [];
        let sentenceStart = 0;
        
        this.captions.forEach((word, index) => {
            if (currentSentence.length === 0) {
                sentenceStart = word.start;
            }
            currentSentence.push(word.text);
            
            // End sentence on punctuation or after 15 words
            if (word.text.match(/[.!?]$/) || currentSentence.length >= 15 || index === this.captions.length - 1) {
                sentences.push({
                    text: currentSentence.join(' '),
                    start: sentenceStart,
                    end: word.end
                });
                currentSentence = [];
            }
        });
        
        this.captionsHistory.innerHTML = sentences
            .slice(-10) // Show last 10 sentences
            .map(sentence => `
                <div class="caption-item">
                    <strong>${this.formatTime(sentence.start)} - ${this.formatTime(sentence.end)}:</strong> ${sentence.text}
                </div>
            `).join('');
        
        // Scroll to bottom
        this.captionsHistory.scrollTop = this.captionsHistory.scrollHeight;
    }
    
    formatTime(seconds) {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }
    
    togglePlayPause() {
        if (this.audioPlayer.paused) {
            this.audioPlayer.play();
        } else {
            this.audioPlayer.pause();
        }
    }
    
    updatePlayButton(isPaused) {
        const icon = this.playPauseBtn.querySelector('svg');
        if (isPaused) {
            icon.innerHTML = '<polygon points="5,3 19,12 5,21"></polygon>';
        } else {
            icon.innerHTML = '<rect x="4" y="3" width="4" height="18"></rect><rect x="12" y="3" width="4" height="18"></rect>';
        }
    }
    
    downloadCaptions() {
        if (this.captions.length === 0) return;
        
        // Convert captions to SRT format
        const srtContent = this.generateSRTContent();
        
        // Create and download file
        const blob = new Blob([srtContent], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${this.currentAudioFile.name.split('.')[0]}_captions.srt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
    
    generateSRTContent() {
        // Group words into sentences for SRT format
        const sentences = [];
        let currentSentence = [];
        let sentenceStart = 0;
        let sentenceIndex = 1;
        
        this.captions.forEach((word, index) => {
            if (currentSentence.length === 0) {
                sentenceStart = word.start;
            }
            currentSentence.push(word.text);
            
            // End sentence on punctuation or after 10 words
            if (word.text.match(/[.!?]$/) || currentSentence.length >= 10 || index === this.captions.length - 1) {
                const startTime = this.formatSRTTime(sentenceStart);
                const endTime = this.formatSRTTime(word.end);
                const text = currentSentence.join(' ');
                
                sentences.push(`${sentenceIndex}\n${startTime} --> ${endTime}\n${text}\n`);
                
                currentSentence = [];
                sentenceIndex++;
            }
        });
        
        return sentences.join('\n');
    }
    
    formatSRTTime(seconds) {
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const secs = Math.floor(seconds % 60);
        const milliseconds = Math.floor((seconds % 1) * 1000);
        
        return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')},${milliseconds.toString().padStart(3, '0')}`;
    }
    
    showError(message) {
        this.updateCaptionsDisplay(`Error: ${message}`);
        console.error(message);
    }
}

// Initialize the application when the DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new AudioCaptioner();
});