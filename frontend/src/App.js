import React, { useState, useRef, useEffect } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';
import { Bar, Line, Pie, Doughnut } from 'react-chartjs-2';
import { Send, Sparkles, BarChart3, TrendingUp, FileText, PieChart, Copy, Check } from 'lucide-react';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  Title,
  Tooltip,
  Legend
);

const MarkdownRenderer = ({ text }) => {
  const parseMarkdown = (md) => {
    const lines = md.split('\n');
    const elements = [];
    let codeBlock = false;
    let codeContent = '';
    let listItems = [];

    lines.forEach((line, idx) => {
      if (line.startsWith('```')) {
        if (codeBlock) {
          elements.push(
            <pre key={`code-${idx}`} className="bg-slate-900 text-slate-100 p-3 rounded-lg overflow-x-auto my-2 text-sm">
              <code>{codeContent}</code>
            </pre>
          );
          codeContent = '';
          codeBlock = false;
        } else {
          codeBlock = true;
        }
        return;
      }

      if (codeBlock) {
        codeContent += line + '\n';
        return;
      }

      if (line.startsWith('# ')) {
        elements.push(<h1 key={idx} className="text-2xl font-bold text-slate-900 mt-4 mb-2">{line.slice(2)}</h1>);
      } else if (line.startsWith('## ')) {
        elements.push(<h2 key={idx} className="text-xl font-bold text-slate-800 mt-3 mb-2">{line.slice(3)}</h2>);
      } else if (line.startsWith('### ')) {
        elements.push(<h3 key={idx} className="text-lg font-bold text-slate-700 mt-2 mb-1">{line.slice(4)}</h3>);
      } else if (line.startsWith('- ') || line.startsWith('* ')) {
        listItems.push(line.slice(2));
      } else if (line.startsWith('**') && line.endsWith('**')) {
        elements.push(<strong key={idx} className="font-bold text-slate-900">{line.slice(2, -2)}</strong>);
      } else if (line.trim() === '') {
        if (listItems.length > 0) {
          elements.push(
            <ul key={`list-${idx}`} className="list-disc list-inside my-2 space-y-1">
              {listItems.map((item, i) => (
                <li key={i} className="text-slate-700">{item}</li>
              ))}
            </ul>
          );
          listItems = [];
        }
        elements.push(<div key={`space-${idx}`} className="h-2" />);
      } else {
        if (listItems.length > 0) {
          elements.push(
            <ul key={`list-${idx}`} className="list-disc list-inside my-2 space-y-1">
              {listItems.map((item, i) => (
                <li key={i} className="text-slate-700">{item}</li>
              ))}
            </ul>
          );
          listItems = [];
        }
        elements.push(<p key={idx} className="text-slate-700 mb-2">{line}</p>);
      }
    });

    if (listItems.length > 0) {
      elements.push(
        <ul key="final-list" className="list-disc list-inside my-2 space-y-1">
          {listItems.map((item, i) => (
            <li key={i} className="text-slate-700">{item}</li>
          ))}
        </ul>
      );
    }

    return elements;
  };

  return <div className="space-y-2">{parseMarkdown(text)}</div>;
};

const App = () => {
  const [question, setQuestion] = useState('');
  const [responses, setResponses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState(null);
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [responses, loading]);

  const copyToClipboard = (text, index) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    if (!question.trim()) return;

    setLoading(true);
    const userQuestion = question.trim();
    setQuestion('');

    const newResponses = [...responses, { type: 'user', content: userQuestion }];
    setResponses(newResponses);

    try {
      const response = await fetch('http://localhost:5000/query', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ question: userQuestion }),
      });

      const data = await response.json();
      
      setResponses(prev => [...prev, { 
        type: 'bot', 
        answer: data.answer,
        chart: data.chart,
        confidence: data.confidence,
        dataPointsUsed: data.dataPointsUsed,
        recommendations: data.recommendations
      }]);
    } catch (error) {
      console.error('Error:', error);
      setResponses(prev => [...prev, { 
        type: 'bot', 
        answer: 'Sorry, I encountered an error processing your request. Please try again.',
        chart: null 
      }]);
    } finally {
      setLoading(false);
    }
  };

  const renderChart = (chartData) => {
    if (!chartData || chartData.type === 'none') return null;

    const data = {
      labels: chartData.labels,
      datasets: [
        {
          label: chartData.title,
          data: chartData.values,
          backgroundColor: [
            'rgba(99, 102, 241, 0.7)',
            'rgba(34, 197, 94, 0.7)',
            'rgba(239, 68, 68, 0.7)',
            'rgba(59, 130, 246, 0.7)',
            'rgba(168, 85, 247, 0.7)',
            'rgba(236, 72, 153, 0.7)',
          ],
          borderColor: [
            'rgb(99, 102, 241)',
            'rgb(34, 197, 94)',
            'rgb(239, 68, 68)',
            'rgb(59, 130, 246)',
            'rgb(168, 85, 247)',
            'rgb(236, 72, 153)',
          ],
          borderWidth: 2,
        },
      ],
    };

    const options = {
      responsive: true,
      maintainAspectRatio: true,
      plugins: {
        legend: {
          position: 'top',
          labels: {
            font: { size: 12, weight: 500 },
            padding: 15,
            usePointStyle: true,
          },
        },
        title: {
          display: true,
          text: chartData.title,
          font: { size: 14, weight: 'bold' },
          padding: 15,
        },
      },
      scales: {
        y: {
          beginAtZero: true,
        },
      },
    };

    switch (chartData.type) {
      case 'bar':
        return <Bar data={data} options={options} />;
      case 'line':
        return <Line data={data} options={options} />;
      case 'pie':
        return <Pie data={data} options={options} />;
      case 'doughnut':
        return <Doughnut data={data} options={options} />;
      default:
        return null;
    }
  };

  return (
    <div className="flex flex-col h-screen bg-gradient-to-br from-slate-50 to-slate-100">
      {/* Header */}
      <div className="bg-gradient-to-r from-indigo-600 to-indigo-700 shadow-lg sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="bg-white/20 p-3 rounded-lg backdrop-blur">
              <BarChart3 className="w-8 h-8 text-white" />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-white flex items-center gap-2">
                Data Analyst Chatbot
                <Sparkles className="w-6 h-6 text-yellow-300" />
              </h1>
              <p className="text-indigo-100 text-sm mt-1">Intelligent data analysis with advanced retrieval</p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden max-w-6xl w-full mx-auto px-4">
        {/* Chat Area */}
        <div className="flex-1 overflow-y-auto py-6 space-y-4">
          {responses.length === 0 && (
            <div className="h-full flex items-center justify-center">
              <div className="text-center">
                <div className="inline-flex items-center justify-center w-16 h-16 bg-indigo-100 rounded-2xl mb-4">
                  <Sparkles className="w-8 h-8 text-indigo-600" />
                </div>
                <h2 className="text-2xl font-bold text-slate-900 mb-4">Welcome to Data Analysis</h2>
                <p className="text-slate-600 mb-6 font-medium">What would you like to explore?</p>
                <div className="grid grid-cols-2 gap-3 text-left">
                  <div className="flex items-start gap-3 p-4 bg-white rounded-lg border border-slate-200 hover:border-indigo-300 hover:shadow-md transition">
                    <BarChart3 className="w-5 h-5 text-indigo-600 mt-0.5 flex-shrink-0" />
                    <span className="text-sm text-slate-700">Analyze production quantities</span>
                  </div>
                  <div className="flex items-start gap-3 p-4 bg-white rounded-lg border border-slate-200 hover:border-indigo-300 hover:shadow-md transition">
                    <TrendingUp className="w-5 h-5 text-green-600 mt-0.5 flex-shrink-0" />
                    <span className="text-sm text-slate-700">Compare budget vs actuals</span>
                  </div>
                  <div className="flex items-start gap-3 p-4 bg-white rounded-lg border border-slate-200 hover:border-indigo-300 hover:shadow-md transition">
                    <PieChart className="w-5 h-5 text-orange-600 mt-0.5 flex-shrink-0" />
                    <span className="text-sm text-slate-700">Create visualizations</span>
                  </div>
                  <div className="flex items-start gap-3 p-4 bg-white rounded-lg border border-slate-200 hover:border-indigo-300 hover:shadow-md transition">
                    <FileText className="w-5 h-5 text-blue-600 mt-0.5 flex-shrink-0" />
                    <span className="text-sm text-slate-700">Insights from Excel data</span>
                  </div>
                </div>
              </div>
            </div>
          )}
          
          {responses.map((response, index) => (
            <div
              key={index}
              className={`flex ${response.type === 'user' ? 'justify-end' : 'justify-start'} animate-fadeIn`}
            >
              <div
                className={`max-w-2xl ${
                  response.type === 'user'
                    ? 'bg-indigo-600 text-white rounded-2xl rounded-tr-sm shadow-md'
                    : 'bg-white text-slate-900 rounded-2xl rounded-tl-sm shadow-sm border border-slate-200'
                } p-5`}
              >
                {response.type === 'user' ? (
                  <p className="text-base leading-relaxed">{response.content}</p>
                ) : (
                  <div className="space-y-4">
                    <div className="prose prose-sm max-w-none">
                      <MarkdownRenderer text={response.answer} />
                    </div>

                    {response.chart && (
                      <div className="mt-6 pt-6 border-t border-slate-200">
                        <div className="bg-gradient-to-br from-slate-50 to-slate-100 p-4 rounded-lg">
                          <div style={{ minHeight: '300px' }}>
                            {renderChart(response.chart)}
                          </div>
                        </div>
                      </div>
                    )}

                    {(response.confidence || response.dataPointsUsed || response.recommendations) && (
                      <div className="mt-4 pt-4 border-t border-slate-200 space-y-3">
                        {/* {response.confidence && (
                          <div className="flex items-center gap-2">
                            <span className={`inline-block px-3 py-1 rounded-full text-xs font-semibold ${
                              response.confidence === 'high' ? 'bg-green-100 text-green-700' :
                              response.confidence === 'medium' ? 'bg-yellow-100 text-yellow-700' :
                              'bg-orange-100 text-orange-700'
                            }`}>
                              Confidence: {response.confidence}
                            </span>
                          </div>
                        )} */}
                        {response.dataPointsUsed && (
                          <div className="text-xs text-slate-600">
                            Data Points Analyzed: {response.dataPointsUsed}
                          </div>
                        )}
                        {response.recommendations && response.recommendations.length > 0 && (
                          <div className="text-xs bg-blue-50 p-3 rounded border border-blue-200">
                            <p className="font-semibold text-blue-900 mb-2">Recommendations:</p>
                            <ul className="list-disc list-inside space-y-1 text-blue-800">
                              {response.recommendations.slice(0, 3).map((rec, i) => (
                                <li key={i}>{rec}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      onClick={() => copyToClipboard(response.answer, index)}
                      className="mt-3 flex items-center gap-2 px-3 py-2 text-xs bg-slate-100 hover:bg-slate-200 rounded text-slate-700 transition"
                    >
                      {copiedIndex === index ? (
                        <>
                          <Check className="w-4 h-4" />
                          Copied!
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          Copy Response
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
          
          {loading && (
            <div className="flex justify-start animate-fadeIn">
              <div className="bg-white text-slate-900 rounded-2xl rounded-tl-sm shadow-sm border border-slate-200 p-4">
                <div className="flex items-center gap-2">
                  <div className="flex gap-1">
                    <div className="w-2 h-2 bg-indigo-600 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                    <div className="w-2 h-2 bg-indigo-600 rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                    <div className="w-2 h-2 bg-indigo-600 rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
                  </div>
                  <span className="text-sm text-slate-600 ml-2">Analyzing your data with advanced retrieval strategies...</span>
                </div>
              </div>
            </div>
          )}
          
          <div ref={messagesEndRef} />
        </div>

        {/* Input Area */}
        <div className="bg-white border-t border-slate-200 px-4 py-4 shadow-lg">
          <div className="flex gap-3 max-w-4xl mx-auto">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && !loading && handleSubmit(e)}
              placeholder="Ask something about your data..."
              className="flex-1 px-4 py-3 border border-slate-300 rounded-full focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition bg-slate-50 text-slate-900 placeholder-slate-500"
              disabled={loading}
            />
            <button
              onClick={handleSubmit}
              disabled={loading || !question.trim()}
              className={`p-3 rounded-full transition flex items-center justify-center gap-2 font-medium ${
                loading || !question.trim()
                  ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                  : 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-md hover:shadow-lg active:scale-95'
              }`}
            >
              <Send className="w-5 h-5" />
            </button>
          </div>
          <p className="text-xs text-slate-500 mt-2 text-center">Press Enter or click send to submit your question</p>
        </div>
      </div>

      <style jsx>{`
        @keyframes fadeIn {
          from {
            opacity: 0;
            transform: translateY(10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .animate-fadeIn {
          animation: fadeIn 0.3s ease-out;
        }
      `}</style>
    </div>
  );
};

export default App;